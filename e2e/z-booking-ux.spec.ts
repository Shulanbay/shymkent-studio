import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { formatDayLabel } from '../lib/booking-dates';
import { addDays, todayInStudio } from '../lib/time';
import { readState } from './env';

// Booking UX: date ribbon, calendar and time sheets, weak network, a slot taken
// meanwhile, Kazakh, keyboard. Runs after the main scenario (file name order),
// in the same temporary dry-run database; uses its own dates and rooms.

test.describe.configure({ mode: 'serial' });

const state = readState();
const db = new PrismaClient({ datasourceUrl: state.databaseUrl });
test.afterAll(() => db.$disconnect());

const day = (offset: number) => addDays(todayInStudio(), offset);

// Each scenario is a different visitor: its own client address (as the proxy would report it),
// so the per-address request limit of the public forms does not join them together.
let visitor = 0;
const nextVisitor = () => ({ 'x-forwarded-for': `10.77.0.${++visitor}` });
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders(nextVisitor());
});

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

async function toSchedule(page: Page, query = 'service=starter&room=lounge', labels = ['Выбрать комнату', 'Выбрать дату и время']) {
  await page.goto(`/book?${query}`);
  for (const name of labels) await page.getByRole('button', { name }).click();
  await expect(page.locator('[role="radiogroup"] [role="radio"]').first()).toBeVisible();
}

test('phone: date ribbon and time sheet, Escape, focus return, errors, one request for a double tap', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/New_York', extraHTTPHeaders: nextVisitor() });
  const page = await context.newPage();
  const errors = trackErrors(page);
  const date = day(10);
  await toSchedule(page);

  // Nothing is typed: there is no date input any more.
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
  await page.locator(`[role="radio"][data-date="${date}"]`).tap();
  await expect(page.locator(`[role="radio"][data-date="${date}"]`)).toHaveAttribute('aria-checked', 'true');

  const trigger = page.locator('button[aria-haspopup="dialog"]');
  await expect(trigger).toContainText('Выберите время');
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Выберите время' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('UTC+5');
  // Escape closes the sheet without choosing and returns focus to the button that opened it.
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('button', { name: 'Сначала выберите время' })).toBeDisabled();

  await trigger.click();
  // Only real slots from the server, grouped by part of the day.
  const offered = await page.evaluate(async (d) => {
    const res = await fetch(`/api/availability?room=lounge&service=starter&date=${d}&duration=60`);
    return ((await res.json()) as { slots: { time: string }[] }).slots.map((s) => s.time);
  }, date);
  const shown = (await sheet.locator('label').allInnerTexts()).map((s) => s.trim());
  expect(shown).toEqual(offered);
  await expect(sheet.getByText('Утро')).toBeVisible();
  await sheet.locator('label', { hasText: '14:00' }).tap();
  // Not chosen until confirmed.
  await expect(page.getByTestId('chosen-slot')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Выбрать 14:00' }).tap();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('chosen-slot')).toHaveText(`${formatDayLabel(date, 'ru')}, 14:00–15:00 · время Шымкента, UTC+5`);
  await expect(page.getByTestId('mobile-summary')).toContainText('20 000 ₸');

  // Calendar sheet: past days are disabled up front.
  await page.getByRole('button', { name: 'Выбрать другую дату' }).click();
  const calendar = page.getByRole('dialog', { name: 'Выберите дату' });
  await expect(calendar.locator(`[data-calendar-date="${date}"]`)).toHaveAttribute('aria-pressed', 'true');
  const disabledPast = calendar.locator('[data-calendar-date]:disabled');
  // Past days are visible only when the chosen date is in the current month (the calendar opens on that month).
  if (date.slice(0, 7) === todayInStudio().slice(0, 7) && Number(todayInStudio().slice(8)) > 1) expect(await disabledPast.count()).toBeGreaterThan(0);
  await calendar.getByRole('button', { name: 'Закрыть' }).click();
  await expect(calendar).toBeHidden();

  await page.getByRole('button', { name: 'Указать контакты' }).click();
  // Sending an empty form explains what is missing instead of a dead button.
  await page.getByRole('button', { name: 'Отправить заявку' }).click();
  await expect(page.locator('#name-error')).toBeVisible();
  await expect(page.locator('#phone-error')).toBeVisible();
  await expect(page.locator('#name')).toBeFocused();
  // Going back keeps everything.
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page.getByTestId('chosen-slot')).toContainText('14:00–15:00');
  await page.getByRole('button', { name: 'Указать контакты' }).click();
  await page.locator('#name').fill('E2E Телефон');
  await page.locator('#phone').fill('7015550031');
  await page.getByRole('checkbox').check();
  const send = page.getByRole('button', { name: 'Отправить заявку' });
  await send.dblclick();
  await expect(page.getByRole('heading', { name: 'Заявка отправлена' })).toBeVisible();
  await expect(page.getByText(/SS-\d{5}/).first()).toBeVisible();
  await expect(page.getByText('Ждёт подтверждения администратора')).toBeVisible();
  await expect(page.getByText(/^Это ещё не окончательная бронь/)).toBeVisible();
  expect(await db.booking.count({ where: { client: { name: 'E2E Телефон' } } })).toBe(1);
  const saved = await db.booking.findFirstOrThrow({ where: { client: { name: 'E2E Телефон' } } });
  // 14:00 in Shymkent is 09:00 UTC, although the phone is in New York time.
  expect(saved.startAt.toISOString()).toBe(`${date}T09:00:00.000Z`);
  expect(saved.totalAmount).toBe(20_000);
  expect(errors).toEqual([]);
  await context.close();
});

test('Kazakh, keyboard only: full booking on a wide screen', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, extraHTTPHeaders: nextVisitor() });
  const page = await context.newPage();
  const errors = trackErrors(page);
  const date = day(11);
  await page.goto('/kk/book?service=pro&room=lounge');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Жазбаны брондау');
  const focusOn = async (selector: string) => page.locator(selector).first().focus();

  await focusOn('button[type="submit"]');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Бөлме және қатысушылар' })).toBeFocused();
  await focusOn('button[type="submit"]');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Күн мен уақыт' })).toBeFocused();

  // Arrow keys move along the available days of the ribbon.
  await page.locator('[role="radio"][data-date]:not([disabled])').first().focus();
  await page.keyboard.press('Space');
  for (let i = 0; i < 30 && (await page.locator('[role="radio"][aria-checked="true"]').getAttribute('data-date')) !== date; i++) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(page.locator(`[role="radio"][data-date="${date}"]`)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Күндіз')).toBeVisible();
  await page.locator('input[name="time"][value="15:00"]').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('chosen-slot')).toHaveText(`${formatDayLabel(date, 'kk')}, 15:00–16:30 · Шымкент уақыты, UTC+5`);
  await focusOn('button[type="submit"]');
  await page.keyboard.press('Enter');
  await page.locator('#name').focus();
  await page.keyboard.type('E2E Қазақша');
  await page.keyboard.press('Tab');
  await page.keyboard.type('7015550032');
  await page.locator('input[type="checkbox"]').focus();
  await page.keyboard.press('Space');
  await focusOn('button[type="submit"]');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Өтінім жіберілді' })).toBeVisible();
  await expect(page.getByText('Әкімшінің растауын күтуде')).toBeVisible();
  // No Russian interface text is left on the Kazakh success screen.
  await expect(page.locator('main')).not.toContainText(/Заявка|Статус|Комната|Итого/);
  const saved = await db.booking.findFirstOrThrow({ where: { client: { name: 'E2E Қазақша' } } });
  expect(saved).toMatchObject({ locale: 'KK', totalAmount: 40_000 });
  expect(saved.startAt.toISOString()).toBe(`${date}T10:00:00.000Z`);
  expect(errors).toEqual([]);
  await context.close();
});

test('a slot taken between choosing and sending returns to the schedule with a clear message', async ({ page }) => {
  const date = day(12);
  await toSchedule(page);
  await page.locator(`[role="radio"][data-date="${date}"]`).click();
  await page.locator('label:has(input[name="time"][value="16:00"])').click();
  await page.getByRole('button', { name: 'Указать контакты' }).click();
  await page.locator('#name').fill('E2E Опоздавший');
  await page.locator('#phone').fill('7015550033');
  await page.getByRole('checkbox').check();
  // Another client books the same time first.
  const other = await page.request.post('/api/bookings', {
    headers: { origin: 'http://localhost:3100', ...nextVisitor() },
    data: { service: 'starter', room: 'lounge', date, time: '16:00', duration: 60, participants: 1, name: 'E2E Первый', phone: '+7 701 555 00 34', agreeTerms: true, locale: 'ru', idempotencyKey: randomUUID() },
  });
  expect(other.status()).toBe(201);
  await page.getByRole('button', { name: 'Отправить заявку' }).click();
  await expect(page.getByRole('heading', { name: 'Дата и время' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'только что заняли' })).toBeVisible();
  // The taken time is gone from the refreshed list and nothing is selected.
  await expect(page.locator('input[name="time"][value="16:00"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Сначала выберите время' })).toBeDisabled();
  // Contacts survive: choose another time and send.
  await page.locator('label:has(input[name="time"][value="18:00"])').click();
  await page.getByRole('button', { name: 'Указать контакты' }).click();
  await expect(page.locator('#name')).toHaveValue('E2E Опоздавший');
  await page.getByRole('button', { name: 'Отправить заявку' }).click();
  await expect(page.getByRole('heading', { name: 'Заявка отправлена' })).toBeVisible();
  expect(await db.booking.count({ where: { client: { name: 'E2E Опоздавший' } } })).toBe(1);
});

test('weak network: skeleton while loading, a stale answer never wins, errors offer retry and WhatsApp', async ({ page }) => {
  const first = day(13);
  await toSchedule(page, 'service=starter&room=large');
  // Slow answers: the skeleton is announced, the page stays usable.
  await page.route('**/api/availability?*', async (route) => {
    const url = new URL(route.request().url());
    await new Promise((r) => setTimeout(r, url.searchParams.get('date') === first ? 1500 : 200));
    await route.continue().catch(() => undefined);
  });
  const other = day(9);
  await page.locator(`[role="radio"][data-date="${first}"]`).click();
  await expect(page.getByRole('status').filter({ hasText: 'Загружаем свободное время' })).toBeVisible();
  // Switch to another day before the slow answer arrives: the list must belong to the new day.
  await page.locator(`[role="radio"][data-date="${other}"]`).click();
  await expect(page.locator('label:has(input[name="time"])').first()).toBeVisible();
  await page.waitForTimeout(1700);
  await expect(page.locator(`[role="radio"][data-date="${other}"]`)).toHaveAttribute('aria-checked', 'true');
  const expected = await page.evaluate(async (d) => {
    const res = await fetch(`/api/availability?room=large&service=starter&date=${d}&duration=60&check=1`);
    return ((await res.json()) as { slots: unknown[] }).slots.length;
  }, other);
  await expect(page.locator('label:has(input[name="time"])')).toHaveCount(expected);
  await page.unroute('**/api/availability?*');

  // The API is down: a clear message, retry and a WhatsApp fallback.
  await page.route('**/api/availability?*', (route) => route.abort());
  await page.locator(`[role="radio"][data-date="${day(7)}"]`).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Нет соединения с сервером' });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', /wa\.me\/77777030501/);
  await page.unroute('**/api/availability?*');
  await alert.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.locator('label:has(input[name="time"])').first()).toBeVisible();
});

test('changing the duration clears the chosen time, says why and updates the price', async ({ page }) => {
  const date = day(12);
  await toSchedule(page);
  await page.locator(`[role="radio"][data-date="${date}"]`).click();
  await page.locator('label:has(input[name="time"])').first().click();
  await expect(page.getByTestId('chosen-slot')).toBeVisible();
  await page.locator('label:has(input[name="duration"][value="90"])').click();
  await expect(page.getByTestId('chosen-slot')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'выберите время заново' })).toBeVisible();
  await expect(page.getByLabel('Ваша заявка').getByText('30 000 ₸')).toBeVisible();
});

test('home page: clear offer, tariff helper, no invented reviews or ratings; no horizontal scroll on phones', async ({ browser, page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  // The heading carries the search phrase (what and where) and the offer.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Подкаст- и видеостудия в ШымкентеЗапишите подкаст или интервью в готовой студии');
  await expect(page.getByText('Запись от 20 000 ₸')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Выбрать время' }).first()).toHaveAttribute('href', '/book');
  await expect(page.getByRole('heading', { name: 'Кому подойдёт студия' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Что вы получите' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Нужен готовый выпуск/ })).toHaveAttribute('href', '/book?service=pro');
  await expect(page.getByText('Рекомендуем для готового выпуска')).toBeVisible();
  await expect(page.getByText('Выбирают чаще всего')).toHaveCount(0);
  // No reviews until the owner supplies real ones, and never a rating in structured data.
  await expect(page.getByRole('heading', { name: 'Отзывы клиентов' })).toHaveCount(0);
  const jsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(jsonLd).not.toMatch(/aggregateRating|"review"/i);
  await expect(page.getByRole('heading', { name: 'Готовы записать выпуск?' })).toBeVisible();
  expect(errors).toEqual([]);

  for (const [width, height] of [
    [320, 568],
    [360, 800],
    [390, 844],
    [430, 932],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, extraHTTPHeaders: nextVisitor() });
    const phone = await context.newPage();
    for (const path of ['/', '/book', '/pricing']) {
      await phone.goto(path);
      await phone.waitForLoadState('networkidle');
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal scroll on ${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
    // Step 3 with the ribbon at this width.
    await phone.goto('/book?service=starter&room=large');
    for (const name of ['Выбрать комнату', 'Выбрать дату и время']) await phone.getByRole('button', { name }).click();
    await expect(phone.locator('[role="radio"][data-date]').first()).toBeVisible();
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal scroll on step 3 at ${width}px`).toBeLessThanOrEqual(1);
    await context.close();
  }
});
