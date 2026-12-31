import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { addDays, todayInStudio } from '../lib/time';
import { readState } from './env';

const state = readState();
const db = new PrismaClient({ datasourceUrl: state.databaseUrl });
test.afterAll(async () => {
  await db.setting.deleteMany({ where: { key: 'operations_routing' } });
  await db.$disconnect();
});

test('staff routing and attention queue are usable from CRM, with no automatic WhatsApp message', async ({ page }) => {
  const owner = await db.user.findUniqueOrThrow({ where: { email: state.ownerEmail } });
  const operator = await db.user.create({ data: { name: 'Test Operator', email: 'ops-operator@example.test', role: 'OPERATOR' } });
  const marketer = await db.user.create({ data: { name: 'Test Marketer', email: 'ops-marketer@example.test', role: 'MARKETER' } });
  await db.user.update({ where: { id: owner.id }, data: { uiLocale: 'ru' } });
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '10.99.4.23' });
  await page.goto('/admin/login?method=password');
  await page.getByLabel('Email').fill(state.ownerEmail);
  await page.getByLabel('Пароль').fill(state.ownerPassword);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/);
  await page.goto('/admin/settings');
  const settings = page.getByRole('region', { name: 'Назначение ответственных' });
  await expect(settings).toBeVisible();
  await expect(settings.locator('#recordingOwner option[value="' + operator.id + '"]')).toHaveCount(1);
  await expect(settings.locator('#recordingOwner option[value="' + marketer.id + '"]')).toHaveCount(0);
  await expect(settings.locator('#postOwner option[value="' + operator.id + '"]')).toHaveCount(0);
  await settings.locator('#leadOwner').selectOption(owner.id);
  await settings.locator('#bookingOwner').selectOption(owner.id);
  await settings.locator('#recordingOwner').selectOption(operator.id);
  await settings.locator('#followupMinutes').fill('45');
  await settings.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect.poll(async () => (await db.setting.findUnique({ where: { key: 'operations_routing' } }))?.value).toMatchObject({ leadOwner: owner.id, bookingOwner: owner.id, recordingOwner: operator.id, followupMinutes: 45 });

  const response = await page.request.post('/api/bookings', {
    headers: { Origin: 'http://localhost:3100' },
    data: { service: 'starter', room: 'large', date: addDays(todayInStudio(), 24), time: '15:00', duration: 60, participants: 2, name: 'Queue Test Customer', phone: '+7 704 000 01 45', email: '', agreeTerms: true, locale: 'ru', idempotencyKey: randomUUID() },
  });
  expect(response.status()).toBe(201);
  const b = await db.booking.findFirstOrThrow({ where: { client: { name: 'Queue Test Customer' } } });
  expect(b.assignedToId).toBe(owner.id);
  expect(b.status).toBe('REQUESTED');
  await page.goto('/admin');
  const queue = page.getByRole('region', { name: 'Требует внимания' });
  await expect(queue).toBeVisible();
  await queue.getByRole('link', { name: /Бронирования без email/ }).click();
  await expect(page).toHaveURL(/attention=email_missing/);
  await expect(page.getByText('Queue Test Customer', { exact: true })).toBeVisible();
  await page.goto('/admin/bookings/' + b.id);
  await expect(page.getByText(/Email не указан: автоматические письма/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'WhatsApp (вручную)' })).toHaveAttribute('href', 'https://wa.me/77040000145');
  expect(await db.booking.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ status: 'REQUESTED', paymentStatus: 'UNPAID' });
});
