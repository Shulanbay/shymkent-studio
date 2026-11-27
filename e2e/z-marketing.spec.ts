import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { readState } from './env';

// Marketer workspace: email-link sign-in, Пиксели и коды (a custom code runs only
// after consent), the landing builder (create → publish → visit → request in the
// CRM) and the button / page / landing reports. Everything stays in the temporary
// database; no vendor id is configured, so nothing third-party loads.

test.describe.configure({ mode: 'serial' });

const state = readState();
const db = new PrismaClient({ datasourceUrl: state.databaseUrl });
test.afterAll(() => db.$disconnect());

let visitor = 0;
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.89.0.${++visitor}` });
});

const email = `marketer-${Date.now()}@example.test`;
const slug = `e2e-promo-${Date.now().toString(36)}`;

async function signInAsMarketer(page: Page) {
  const user = (await db.user.findUnique({ where: { email } })) ?? (await db.user.create({ data: { name: 'E2E Marketer', email, role: 'MARKETER', passwordHash: null } }));
  // Equivalent of the emailed one-time link (no email is sent in tests).
  const token = randomBytes(32).toString('base64url');
  await db.loginToken.create({ data: { userId: user.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 10 * 60_000) } });
  await page.goto(`/admin/login/verify?token=${token}`);
  await page.getByRole('button', { name: 'Войти в CRM' }).click();
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  return user;
}

test('marketer: sees analytics, pixels and landings — nothing else', async ({ page }) => {
  await signInAsMarketer(page);
  const nav = page.getByRole('navigation', { name: 'Разделы CRM' });
  await expect(nav.getByRole('link')).toHaveText(['Аналитика', 'Лендинги', 'Пиксели и коды', 'Мой аккаунт']);
  for (const path of ['/admin/bookings', '/admin/clients', '/admin/settings', '/admin/users', '/admin/payments', '/admin/leads']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/forbidden$/);
  }
  const tabs = page.getByRole('navigation', { name: 'Разделы аналитики' });
  await page.goto('/admin/analytics');
  await expect(tabs.getByRole('link')).toHaveText(['Обзор', 'Кнопки', 'Страницы', 'Посетители', 'Лендинги', 'Диагностика']);
});

test('Пиксели и коды: a custom code is saved and runs on the site only after consent', async ({ page, browser }) => {
  await signInAsMarketer(page);
  await page.goto('/admin/marketing');
  await expect(page.getByRole('heading', { name: 'Пиксели и коды', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: '+ Другой код' }).click();
  const snippet = page.getByTestId('snippet').last();
  await snippet.getByLabel('Название', { exact: true }).fill('E2E ChatGPT Ads');
  await snippet.getByLabel('Код', { exact: true }).fill('<script>window.__e2eSnippet = (window.__e2eSnippet || 0) + 1;</script>');
  await page.getByRole('button', { name: 'Сохранить коды' }).click();
  await expect(page.getByText('Коды сохранены.')).toBeVisible();
  const stored = await db.setting.findUniqueOrThrow({ where: { key: 'marketing_tracking' } });
  expect(JSON.stringify(stored.value)).toContain('E2E ChatGPT Ads');

  // Server token: write-only.
  const tokenForm = page.locator('form', { has: page.locator('#sec-PINTEREST_CONVERSIONS_ACCESS_TOKEN') });
  await tokenForm.locator('input[type="password"]').fill('pina_e2e_token_value');
  await tokenForm.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByTestId('secret-status-PINTEREST_CONVERSIONS_ACCESS_TOKEN')).toHaveText('Задан в CRM');
  await expect(page.locator('body')).not.toContainText('pina_e2e_token_value');

  // A visitor (new browser, no CRM session).
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.89.1.1' } });
  const visitorPage = await ctx.newPage();
  await visitorPage.goto('/');
  await expect(visitorPage.getByTestId('consent-banner')).toBeVisible();
  await visitorPage.waitForTimeout(300);
  expect(await visitorPage.evaluate(() => (window as unknown as { __e2eSnippet?: number }).__e2eSnippet)).toBeUndefined();
  await visitorPage.getByTestId('consent-banner').getByRole('button', { name: 'Принять все' }).click();
  await expect.poll(() => visitorPage.evaluate(() => (window as unknown as { __e2eSnippet?: number }).__e2eSnippet)).toBe(1);
  // Client-side navigation does not run it twice.
  await visitorPage.getByRole('link', { name: 'Цены', exact: true }).first().click();
  await expect(visitorPage).toHaveURL(/\/pricing$/);
  await visitorPage.waitForTimeout(300);
  expect(await visitorPage.evaluate(() => (window as unknown as { __e2eSnippet?: number }).__e2eSnippet)).toBe(1);
  await ctx.close();

  // Clean up so later specs see the site without the code.
  await page.goto('/admin/marketing');
  await page.getByTestId('snippet').last().getByRole('button', { name: 'Удалить' }).click();
  await page.getByRole('button', { name: 'Сохранить коды' }).click();
  await expect(page.getByText('Коды сохранены.')).toBeVisible();
});

test('landing builder: create → publish → visit → button click and request reach the CRM', async ({ page, browser }) => {
  await signInAsMarketer(page);
  await page.goto('/admin/marketing/landings');
  await page.getByLabel('Название страницы').fill('E2E промо');
  await page.getByLabel('Адрес', { exact: true }).fill(slug);
  await page.getByRole('button', { name: 'Создать' }).click();
  await expect(page).toHaveURL(/\/admin\/marketing\/landings\/[\w-]+$/);
  await expect(page.getByTestId('landing-block')).toHaveCount(6);

  // Edit the first screen and publish.
  const hero = page.getByTestId('landing-block').first();
  await hero.getByLabel('Заголовок', { exact: true }).fill('Запишите подкаст за один день');
  await page.getByLabel('Опубликован (адрес открывается на сайте)').check();
  await page.getByRole('button', { name: 'Сохранить страницу' }).click();
  await expect(page.getByText('Страница сохранена.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Открыть на сайте' })).toBeVisible();

  // Public visitor from an Instagram ad.
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.89.2.1' } });
  const v = await ctx.newPage();
  const res = await v.goto(`/${slug}?utm_source=instagram&utm_medium=paid_social&utm_campaign=e2e_landing&fbclid=IwAR-e2e-landing`);
  expect(res?.status()).toBe(200);
  await expect(v.getByRole('heading', { name: 'Запишите подкаст за один день', level: 1 })).toBeVisible();
  expect(await v.locator('meta[name="robots"]').getAttribute('content')).toMatch(/noindex/);
  await v.getByTestId('consent-banner').getByRole('button', { name: 'Принять все' }).click();
  await v.locator('[data-analytics-id="hero-book"]').first().evaluate((a: HTMLAnchorElement) => {
    a.addEventListener('click', (e) => e.preventDefault(), { once: true });
    a.click();
  });
  await v.getByLabel('Имя').fill('Лендинг Тест');
  await v.getByLabel('Телефон').fill('+7 705 555 66 77');
  await v.getByRole('checkbox').check();
  await v.getByRole('button', { name: 'Оставить заявку' }).click();
  await expect(v.getByTestId('landing-lead-success')).toBeVisible();
  await v.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await ctx.close();

  const lead = await db.lead.findFirstOrThrow({ where: { client: { normalizedPhone: '+77055556677' } }, include: { attribution: true } });
  expect(lead).toMatchObject({ source: 'landing', contactMethod: 'form' });
  expect(lead.attribution).toMatchObject({ landingSlug: slug, platform: 'meta', channel: 'paid', campaign: 'e2e_landing', clickIds: { fbclid: 'IwAR-e2e-landing' } });
  await expect
    .poll(async () => (await db.analyticsEvent.findMany({ where: { path: `/${slug}` }, select: { name: true } })).map((e) => e.name), { timeout: 10_000 })
    .toEqual(expect.arrayContaining(['page_view', 'cta_impression', 'click_cta', 'form_start', 'form_submit', 'generate_lead']));

  // Reports.
  await page.goto('/admin/analytics/buttons?period=7d');
  await expect(page.getByRole('row', { name: /hero-book/ }).first()).toBeVisible();
  await page.goto('/admin/analytics/landings?period=7d');
  const row = page.getByRole('row', { name: /E2E промо/ });
  await expect(row).toBeVisible();
  await page.goto('/admin/analytics/pages?period=7d');
  await expect(page.getByRole('row', { name: new RegExp(`/${slug}`) }).first()).toBeVisible();

  // Unpublished pages disappear from the site.
  const editor = await db.landingPage.findFirstOrThrow({ where: { slug } });
  await page.goto(`/admin/marketing/landings/${editor.id}`);
  await page.getByLabel('Опубликован (адрес открывается на сайте)').uncheck();
  await page.getByRole('button', { name: 'Сохранить страницу' }).click();
  await expect(page.getByText('Страница сохранена.')).toBeVisible();
  await expect.poll(async () => (await page.request.get(`/${slug}`)).status(), { timeout: 40_000, intervals: [2_000] }).toBe(404);
});
