import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { DICTIONARY } from '../lib/admin-i18n';
import { readState } from './env';

// CRM in Russian, Kazakh and English: switching, persistence (reload and a
// new sign-in), Russian by default for analysts, filters kept, no raw
// translation keys on any page, layouts that survive long words on phones.

test.describe.configure({ mode: 'serial' });

const state = readState();
const db = new PrismaClient({ datasourceUrl: state.databaseUrl });
const KEYS = Object.keys(DICTIONARY);
const SHOTS = process.env.I18N_SCREENSHOT_DIR;

let visitor = 0;
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.99.0.${++visitor}` });
});
test.afterAll(async () => {
  await db.user.updateMany({ where: { email: state.ownerEmail }, data: { uiLocale: null } });
  await db.$disconnect();
});

async function signInByLink(page: Page, email: string) {
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const token = randomBytes(32).toString('base64url');
  await db.loginToken.create({ data: { userId: user.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 10 * 60_000) } });
  await page.goto(`/admin/login/verify?token=${token}`);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/admin\/login/);
}

/** No dictionary key may be visible as text (a missing translation would show its key). */
async function expectNoRawKeys(page: Page) {
  const text = await page.locator('body').innerText();
  const raw = KEYS.filter((k) => text.includes(k));
  expect(raw, page.url()).toEqual([]);
}

async function switchTo(page: Page, short: 'RU' | 'KK' | 'EN') {
  const group = page.getByTestId('admin-language').filter({ visible: true }).first();
  await group.getByRole('button', { name: { RU: 'Русский', KK: 'Қазақша', EN: 'English' }[short] }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', short.toLowerCase());
}

test('analyst: Russian by default, switches to Kazakh and English without losing filters, keeps the choice', async ({ page }) => {
  const email = `analyst-i18n-${Date.now()}@example.test`;
  await db.user.create({ data: { name: 'Аналитик Тест', email, role: 'ANALYST', passwordHash: null } });
  await signInByLink(page, email);
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByRole('heading', { name: 'Маркетинговая аналитика' })).toBeVisible();

  // Filters and period in the URL survive switching languages.
  await page.goto('/admin/analytics?period=30d&platform=google&campaign=e2e_search');
  await switchTo(page, 'KK');
  await expect(page).toHaveURL(/\/admin\/analytics\?period=30d&platform=google&campaign=e2e_search$/);
  await expect(page.getByRole('heading', { name: 'Маркетингтік аналитика' })).toBeVisible();
  await expect(page.locator('#f-period')).toHaveValue('30d');
  await expect(page.locator('#f-platform')).toHaveValue('google');
  await expect(page.getByRole('navigation', { name: 'CRM бөлімдері' }).getByRole('link')).toHaveText(['Аналитика', 'Менің аккаунтым']);
  await expectNoRawKeys(page);

  // Reload: still Kazakh (saved in the profile).
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'kk');
  expect((await db.user.findUniqueOrThrow({ where: { email } })).uiLocale).toBe('kk');

  await switchTo(page, 'EN');
  await expect(page.getByRole('heading', { name: 'Marketing analytics' })).toBeVisible();
  await expect(page.locator('#f-platform')).toHaveValue('google');
  // English dates (MM/DD/YYYY) in the period line.
  await expect(page.getByText(/Last 30 days: \d{2}\/\d{2}\/\d{4} — \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
  await expectNoRawKeys(page);

  // Signing out and in again keeps English; the sign-in page itself is in English too.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(page.getByRole('heading', { name: 'Staff sign-in' })).toBeVisible();
  await signInByLink(page, email);
  await expect(page.getByRole('heading', { name: 'Marketing analytics' })).toBeVisible();

  // No access message in English.
  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();

  // Back to Russian.
  await page.goto('/admin/analytics');
  await switchTo(page, 'RU');
  await expect(page.getByRole('heading', { name: 'Маркетинговая аналитика' })).toBeVisible();
});

test('owner: every CRM page renders in all three languages without raw keys', async ({ page }) => {
  await page.goto('/admin/login?method=password');
  await page.getByLabel('Email').fill(state.ownerEmail);
  await page.getByLabel('Пароль').fill(state.ownerPassword);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/);
  const booking = await db.booking.findFirst({ select: { id: true } });
  const pages = [
    '/admin',
    '/admin/leads',
    '/admin/leads?view=table',
    '/admin/bookings',
    ...(booking ? [`/admin/bookings/${booking.id}`] : []),
    '/admin/calendar',
    '/admin/calendar?view=week',
    '/admin/payments',
    '/admin/payments?tab=debts',
    '/admin/production',
    '/admin/tours',
    '/admin/clients',
    '/admin/integrations',
    '/admin/users',
    '/admin/settings',
    '/admin/settings/catalog',
    '/admin/analytics',
    '/admin/analytics/diagnostics',
    '/admin/analytics/spend',
    '/admin/analytics/buttons',
    '/admin/analytics/pages',
    '/admin/analytics/visitors',
    '/admin/analytics/landings',
    '/admin/marketing',
    '/admin/marketing/landings',
    '/admin/account',
  ];
  for (const locale of ['kk', 'en', 'ru'] as const) {
    await db.user.update({ where: { email: state.ownerEmail }, data: { uiLocale: locale } });
    for (const path of pages) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expectNoRawKeys(page);
    }
  }
  await db.user.update({ where: { email: state.ownerEmail }, data: { uiLocale: null } });
});

test('owner: shared shell, real navigation, translated filters and public isolation', async ({ page }) => {
  await page.goto('/admin/login?method=password');
  await page.getByLabel('Email').fill(state.ownerEmail);
  await page.getByLabel('Пароль').fill(state.ownerPassword);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/);
  const nav = page.getByRole('navigation', { name: 'Разделы CRM' });
  expect((await nav.getByRole('link').allTextContents()).slice(0, 6)).toEqual(['Главная', 'Бронирования', 'Клиенты', 'Услуги', 'Финансы', 'Настройки']);
  await expect(page.locator('[data-admin-crm]')).toHaveCSS('background-color', 'rgb(248, 250, 252)');
  await expect(page.locator('aside')).toHaveCSS('background-color', 'rgb(17, 24, 39)');
  await page.goto('/admin/bookings?status=CONFIRMED');
  await switchTo(page, 'EN');
  await expect(page.getByRole('heading', { name: 'Bookings' })).toBeVisible();
  await expect(page.locator('#status option[value="CONFIRMED"]')).toHaveText('Confirmed');
  await expect(page.locator('#status')).toHaveValue('CONFIRMED');
  await expect(page.getByRole('navigation', { name: 'CRM sections' }).getByRole('link', { name: 'Bookings' })).toHaveAttribute('aria-current', 'page');
  // Repeated same-route switches must refresh both the client shell and server page.
  await switchTo(page, 'RU');
  await expect(page).toHaveURL(/\/admin\/bookings\?status=CONFIRMED$/);
  await expect(page.getByRole('heading', { name: 'Бронирования' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Разделы CRM' }).getByRole('link', { name: 'Бронирования' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#status option[value="CONFIRMED"]')).toHaveText('Подтверждён');
  await switchTo(page, 'EN');
  await expect(page.getByRole('heading', { name: 'Bookings' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'CRM sections' }).getByRole('link', { name: 'Bookings' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#status')).toHaveValue('CONFIRMED');
  await page.getByRole('link', { name: 'Services', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/catalog$/);
  await expect(page.getByRole('heading', { name: 'Services' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Services', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Finance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Finance' })).toBeVisible();
  await switchTo(page, 'RU');
  await expect(page.getByRole('heading', { name: 'Финансы' })).toBeVisible();
  await page.goto('/');
  await expect(page.locator('[data-admin-crm]')).toHaveCount(0);
  await expect(page.getByTestId('admin-language')).toHaveCount(0);
});

test('mobile: accessible drawer shows all permitted routes and closes on route, Escape or close button', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 600 }, extraHTTPHeaders: { 'x-forwarded-for': `10.99.2.${++visitor}` } });
  const page = await context.newPage();
  try {
    await page.goto('/admin/login?method=password');
    await page.getByLabel('Email').fill(state.ownerEmail);
    await page.getByLabel('Пароль').fill(state.ownerPassword);
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(page).not.toHaveURL(/\/admin\/login/);
    await page.goto('/admin/bookings?status=CONFIRMED');
    await expect(page.getByTestId('admin-language')).toBeVisible();
    const toggle = page.getByTestId('admin-mobile-menu');
    const drawer = page.locator('#admin-mobile-drawer');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(drawer).not.toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toBeVisible();
    const nav = drawer.getByRole('navigation', { name: 'Разделы CRM' });
    expect((await nav.getByRole('link').allTextContents()).slice(0, 6)).toEqual(['Главная', 'Бронирования', 'Клиенты', 'Услуги', 'Финансы', 'Настройки']);
    await expect(nav.getByRole('link', { name: 'Бронирования' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link')).toHaveCount(16);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/drawer-mobile-ru.png` });
    const last = nav.getByRole('link', { name: 'Мой аккаунт' });
    await last.scrollIntoViewIfNeeded();
    expect(await page.getByTestId('admin-mobile-nav-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await switchTo(page, 'EN');
    await expect(page).toHaveURL(/\/admin\/bookings\?status=CONFIRMED$/);
    await toggle.click();
    const englishNav = drawer.getByRole('navigation', { name: 'CRM sections' });
    expect(await page.getByTestId('admin-mobile-nav-scroll').evaluate((el) => el.scrollTop)).toBe(0);
    expect((await englishNav.getByRole('link').allTextContents()).slice(0, 6)).toEqual(['Dashboard', 'Bookings', 'Clients', 'Services', 'Finance', 'Settings']);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/drawer-mobile-en.png` });
    await drawer.getByRole('button', { name: 'Close menu' }).click();
    await expect(drawer).not.toBeVisible();
    await toggle.click();
    await englishNav.getByRole('link', { name: 'Services', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/settings\/catalog$/);
    await expect(drawer).not.toBeVisible();
    await toggle.click();
    await expect(drawer.getByRole('link', { name: 'Services', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.setViewportSize({ width: 1366, height: 900 });
    await expect(drawer).not.toBeVisible();
    await expect(page.getByRole('navigation', { name: 'CRM sections' })).toBeVisible();
    await switchTo(page, 'RU');
  } finally {
    await context.close();
  }
});

test('phone and desktop: the dashboard fits in every language (long Russian and Kazakh labels)', async ({ browser }) => {
  for (const viewport of [
    { width: 390, height: 844, name: 'mobile' },
    { width: 1366, height: 900, name: 'desktop' },
  ]) {
    const context = await browser.newContext({ viewport, extraHTTPHeaders: { 'x-forwarded-for': `10.99.1.${++visitor}` } });
    const page = await context.newPage();
    await page.goto('/admin/login?method=password');
    await page.getByLabel('Email').fill(state.ownerEmail);
    await page.getByLabel('Пароль').fill(state.ownerPassword);
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(page).not.toHaveURL(/\/admin\/login/);
    for (const locale of ['ru', 'kk', 'en'] as const) {
      await db.user.update({ where: { email: state.ownerEmail }, data: { uiLocale: locale } });
      await page.goto('/admin/analytics?period=30d');
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      // The page itself never scrolls sideways (wide tables scroll inside their own box).
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${viewport.name} ${locale}`).toBeLessThanOrEqual(1);
      // KPI cards keep their text inside.
      const clipped = await page.locator('[data-kpi]').evaluateAll((cards) => cards.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
      expect(clipped, `${viewport.name} ${locale}`).toBe(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/analytics-${viewport.name}-${locale}.png`, fullPage: true });
      await page.goto('/admin');
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      const dashboardOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(dashboardOverflow, `dashboard ${viewport.name} ${locale}`).toBeLessThanOrEqual(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/dashboard-${viewport.name}-${locale}.png`, fullPage: true });
    }
    await context.close();
  }
  await db.user.update({ where: { email: state.ownerEmail }, data: { uiLocale: null } });
});
