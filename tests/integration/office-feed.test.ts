import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GET } from '@/app/api/office/v1/snapshot/route';
import { useFakeIntegrationEnv } from '../support/api';
import { db, resetCatalog, truncateAll } from '../support/db';
import { publicBooking } from '../support/fixtures';

const TOKEN = 'office-test-token-0123456789-abcdefghijklmnop';

function request(auth?: string) {
  const headers: Record<string, string> = { host: 'localhost:3000' };
  if (auth !== undefined) headers.authorization = auth;
  return new NextRequest('http://localhost:3000/api/office/v1/snapshot', { headers });
}

beforeAll(async () => {
  useFakeIntegrationEnv();
  await resetCatalog();
});
beforeEach(async () => {
  await truncateAll();
  process.env.OFFICE_API_TOKEN = TOKEN;
});
afterAll(() => {
  delete process.env.OFFICE_API_TOKEN;
});

describe('office feed', () => {
  it('answers 404 without the token, with a wrong token, and when the token is not configured', async () => {
    expect((await GET(request())).status).toBe(404);
    expect((await GET(request(`Bearer ${TOKEN}x`))).status).toBe(404);
    expect((await GET(request(TOKEN))).status).toBe(404);
    delete process.env.OFFICE_API_TOKEN;
    expect((await GET(request(`Bearer ${TOKEN}`))).status).toBe(404);
    process.env.OFFICE_API_TOKEN = 'short';
    expect((await GET(request('Bearer short'))).status).toBe(404);
  });

  it('returns clients, deals, payments and upcoming bookings without contact details', async () => {
    const booking = await publicBooking();
    await db.payment.create({
      data: { bookingId: booking.id, amount: 5000, signedAmount: 5000, method: 'CASH', status: 'PAID', paidAt: new Date() },
    });
    await db.lead.create({ data: { clientId: booking.clientId, status: 'OFFER_SENT', title: 'Подкаст на месяц', expectedAmount: 120000 } });

    const res = await GET(request(`Bearer ${TOKEN}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();

    expect(body.version).toBe(1);
    expect(body.studio).toMatchObject({ id: 'shymkent', timezone: 'Asia/Almaty', currency: 'KZT' });
    expect(body.summary.clientsTotal).toBe(1);
    expect(body.summary.revenue30d).toBe(5000);
    expect(body.summary.upcomingBookings14d).toBe(1);
    expect(body.bookings).toHaveLength(1);
    expect(body.bookings[0]).toMatchObject({ code: `SS-${String(booking.bookingNumber).padStart(6, '0')}`, clientName: 'Тест Клиент' });
    expect(body.payments[0]).toMatchObject({ amount: 5000, method: 'CASH' });
    expect(body.deals).toEqual([expect.objectContaining({ title: 'Подкаст на месяц', status: 'OFFER_SENT', expectedAmount: 120000 })]);
    expect(body.summary.openDealsAmount).toBe(120000);

    const text = JSON.stringify(body);
    expect(text).not.toContain('client@example.test');
    expect(text).not.toContain('700 000 00 01');
    expect(text).not.toContain('+7700');
  });
});
