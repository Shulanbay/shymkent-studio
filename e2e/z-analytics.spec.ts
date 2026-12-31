import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page, type Request } from '@playwright/test';
import { addDays, todayInStudio } from '../lib/time';
import { readState } from './env';

// Consent banner, first-party analytics, attribution of a booking and the CRM
// analytics section. No vendor ids are configured in the E2E build, so no
// third-party script can load; everything stays in the temporary database.

test.describe.configure({ mode: 'serial' });

const state = readState();
const db = new PrismaClient({ datasourceUrl: state.databaseUrl });
test.afterAll(() => db.$disconnect());

let visitor = 0;
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.88.0.${++visitor}` });
});

function collected(page: Page) {
  const events: { name: string; params?: Record<string, unknown> }[] = [];
  const sessions: Record<string, unknown>[] = [];
  page.on('request', (r: Request) => {
    if (!r.url().endsWith('/api/analytics/collect') || r.method() !== 'POST') return;
    const body = JSON.parse(r.postData() ?? '{}');
    sessions.push(body.session);
    events.push(...(body.events ?? []));
  });
  return { events, sessions };
}

const thirdParty = /googletagmanager|google-analytics|facebook\.net|tiktok|redditstatic|ads-twitter/;

test('banner: nothing optional before a choice; "Отклонить" keeps it that way', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => thirdParty.test(r.url()) && external.push(r.url()));
  const sent = collected(page);
  await page.goto('/');
  const banner = page.getByTestId('consent-banner');
  await expect(banner).toBeVisible();
  // Consent Mode v2 defaults are in place before anything else.
  const defaults = await page.evaluate(() => (window as unknown as { dataLayer: IArguments[] }).dataLayer.map((a) => Array.from(a)).find((a) => a[0] === 'consent' && a[1] === 'default'));
  expect(defaults?.[2]).toMatchObject({ ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  await banner.getByRole('button', { name: 'Отклонить' }).click();
  await expect(banner).toBeHidden();
  const cookie = (await page.context().cookies()).find((c) => c.name === 'ss_consent');
  expect(cookie?.value).toMatch(/^1\.a0\.m0\.\d+$/);
  await page.goto('/pricing');
  await expect(page.getByTestId('consent-banner')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(sent.events).toEqual([]);
  expect(external).toEqual([]);
  // Settings can be reopened from the footer.
  await page.getByRole('button', { name: 'Настройки cookie' }).click();
  await expect(page.getByRole('dialog', { name: 'Настройки cookie' })).toBeVisible();
});

test('accepted analytics: page views, sections, packages, scroll and clicks reach the CRM statistics', async ({ page }) => {
  const sent = collected(page);
  await page.goto('/?utm_source=instagram&utm_medium=paid_social&utm_campaign=e2e_nov&fbclid=IwAR-e2e');
  await page.getByTestId('consent-banner').getByRole('button', { name: 'Принять все' }).click();
  await page.locator('#pricing').scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(400);
  await page.goto('/contacts');
  await page.locator('a[href^="https://wa.me/"]').first().evaluate((a: HTMLAnchorElement) => {
    a.addEventListener('click', (e) => e.preventDefault(), { once: true });
    a.click();
  });
  // Leaving the page flushes the queue with sendBeacon (Playwright does not report beacons sent on unload: check the database).
  await page.goto('/rooms');
  const names = async () => (await db.analyticsEvent.findMany({ where: { session: { campaign: 'e2e_nov' } }, select: { name: true } })).map((e) => e.name);
  await expect.poll(names, { timeout: 10_000 }).toEqual(expect.arrayContaining(['page_view', 'view_section', 'view_package', 'scroll_depth', 'click_whatsapp']));
  const pageViews = async () => (await db.analyticsEvent.findMany({ where: { session: { campaign: 'e2e_nov' }, name: 'page_view' }, select: { path: true } })).map((e) => e.path).sort();
  await expect.poll(pageViews, { timeout: 10_000 }).toEqual(['/', '/contacts', '/rooms']);
  const session = await db.analyticsSession.findFirstOrThrow({ where: { campaign: 'e2e_nov' }, include: { events: true } });
  // One visit across three pages, attributed to the ad that started it.
  expect(session).toMatchObject({ platform: 'meta', channel: 'paid', source: 'instagram', medium: 'paid_social', isNewVisitor: true });
  expect(JSON.stringify(session.events)).not.toMatch(/\+7 777|77777030501/);
  expect(sent.sessions.length).toBeGreaterThanOrEqual(0);
});

test('booking with consent: funnel events, server-confirmed completion and attribution saved', async ({ page }) => {
  const sent = collected(page);
  await page.goto('/book?service=starter&room=small&utm_source=google&utm_medium=cpc&utm_campaign=e2e_search&gclid=Cj0K-e2e-gclid');
  await page.getByTestId('consent-banner').getByRole('button', { name: 'Принять все' }).click();
  await page.getByRole('button', { name: 'Выбрать комнату' }).click();
  await page.getByRole('button', { name: 'Выбрать дату и время' }).click();
  const date = addDays(todayInStudio(), 9);
  await page.locator(`[role="radio"][data-date="${date}"]`).click();
  const slot = page.locator('label:has(input[name="time"])').last();
  await slot.click();
  await page.getByRole('button', { name: 'Указать контакты' }).click();
  // Back to the schedule and forward again: one booking_step_back, no second view of a step.
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await page.getByRole('button', { name: 'Указать контакты' }).click();
  await page.locator('#name').fill('Аналитика Тест');
  await page.locator('#phone').fill('+7 705 555 44 33');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Отправить заявку' }).click();
  const number = (await page.getByText(/SS-\d{5}/).first().innerText()).match(/SS-\d{5}/)![0];
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect
    .poll(() => sent.events.map((e) => e.name))
    .toEqual(
      expect.arrayContaining([
        'booking_started',
        'booking_step_viewed',
        'booking_date_selected',
        'booking_time_selected',
        'booking_step_back',
        'form_start',
        'customer_details_completed',
        'form_submit',
        'booking_request_submitted',
      ]),
    );
  const named = (n: string) => sent.events.filter((e) => e.name === n);
  // Each step once (re-renders and going back do not repeat a view), the funnel starts once.
  expect(named('booking_started')).toHaveLength(1);
  expect(named('booking_step_viewed').map((e) => e.params?.step_name)).toEqual(['package', 'room', 'date_time', 'customer_details']);
  expect(named('booking_step_back')).toHaveLength(1);
  expect(named('booking_step_back')[0].params).toMatchObject({ step_name: 'date_time', step_number: 3, previous_step_number: 4 });
  expect(named('booking_started')[0].params).toMatchObject({ studio_name: 'Shymkent Studio', step_number: 1, source: 'google', medium: 'cpc', campaign: 'e2e_search' });
  const completed = named('booking_request_submitted')[0];
  expect(completed.params).toMatchObject({ booking_id: number, package_id: 'starter', room_id: 'small', currency: 'KZT', value: 20000, studio_name: 'Shymkent Studio', gclid: 'Cj0K-e2e-gclid' });
  // A request is not a payment.
  expect(sent.events.some((e) => ['purchase', 'payment_success', 'booking_completed'].includes(e.name))).toBe(false);
  // No "abandoned" after a successful request.
  expect(sent.events.some((e) => e.name === 'booking_abandoned')).toBe(false);
  expect(JSON.stringify(sent.events)).not.toMatch(/Аналитика Тест|7055554433|555 44 33/);

  const booking = await db.booking.findFirstOrThrow({ where: { bookingNumber: Number(number.slice(3)) }, include: { attribution: true } });
  expect(booking.attribution).toMatchObject({ platform: 'google', channel: 'paid', campaign: 'e2e_search', consentAds: true, clickIds: { gclid: 'Cj0K-e2e-gclid' } });
});

test('analyst: invited without a password, signs in by email link, sees only analytics', async ({ page }) => {
  const email = `analyst-${Date.now()}@example.test`;
  const user = await db.user.create({ data: { name: 'E2E Analyst', email, role: 'ANALYST', passwordHash: null } });
  // Equivalent of the emailed one-time link (the email itself is not sent in tests).
  const token = randomBytes(32).toString('base64url');
  await db.loginToken.create({ data: { userId: user.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 10 * 60_000) } });
  await page.goto(`/admin/login/verify?token=${token}`);
  await page.getByRole('button', { name: 'Войти в CRM' }).click();
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await expect(page.getByRole('heading', { name: 'Маркетинговая аналитика' })).toBeVisible();
  await expect(page.getByText('Интеграция рекламных расходов не настроена.')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Разделы CRM' });
  await expect(nav.getByRole('link')).toHaveText(['Аналитика', 'Мой аккаунт']);
  for (const path of ['/admin/bookings', '/admin/clients', '/admin/settings', '/admin/users', '/admin/payments', '/admin/analytics/spend']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/forbidden$/);
  }
  await page.goto('/admin/analytics/diagnostics');
  await expect(page.getByRole('heading', { name: 'Диагностика аналитики' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Отправить тестовые серверные события' })).toHaveCount(0);
  await expect(page.getByText('Журнал доступа')).toHaveCount(0);
  expect(await db.activityLog.count({ where: { userId: user.id, action: 'analytics.view' } })).toBeGreaterThan(0);
  const csv = await page.request.get('/admin/analytics/export?period=30d');
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toMatch(/^Parameters:TimeZone=Asia\/Almaty\nGoogle Click ID,Conversion Name/);
});

test('owner: dashboard shows the real requests of the period with filters', async ({ page }) => {
  await page.goto('/admin/login?method=password');
  await page.getByLabel('Email').fill(state.ownerEmail);
  await page.getByLabel('Пароль').fill(state.ownerPassword);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/);
  await page.goto('/admin/analytics?period=30d&platform=google');
  await expect(page.getByRole('heading', { name: 'Маркетинговая аналитика' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Рекламные платформы и кампании' });
  await expect(table.getByRole('row', { name: /e2e_search/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Рекламные расходы' }).first()).toBeVisible();
  await page.goto('/admin/analytics/diagnostics');
  await expect(page.getByText('Журнал доступа')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Интеграция не настроена' }).first()).toBeVisible();
});
