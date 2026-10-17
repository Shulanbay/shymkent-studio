import { NextRequest } from 'next/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { settlePendingPayment, reversePayment } from '@/lib/admin/payments';
import type { SessionUser } from '@/lib/auth/service';
import { applyCardOutcome, reconcileRecentCardPayments, refundCardPayment, startCardPayment } from '@/lib/payments/card';
import { resetEpayTokenCache } from '@/lib/payments/epay';
import { signPayToken } from '@/lib/payments/epay-core';
import { POST as callback } from '@/app/api/payments/epay/callback/route';
import { POST as start } from '@/app/api/pay/[token]/start/route';
import { useFakeIntegrationEnv, postJson } from '../support/api';
import { db, resetCatalog, truncateAll } from '../support/db';
import { makeStaff, publicBooking } from '../support/fixtures';

// Halyk ePay is replaced by an in-memory fake: nothing leaves the machine.

interface FakeTx {
  invoiceId: string;
  amount: number;
  secret: string;
  status: string;
  id: string;
}
const bank = {
  txs: new Map<string, FakeTx>(),
  refunds: [] as { id: string; amount: number }[],
  charges: [] as string[],
  failToken: false,
  failRefund: false,
};

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  if (url.includes('oauth2/token')) {
    if (bank.failToken) return json({ error: 'down' }, 500);
    const form = init?.body as FormData;
    const invoiceId = form.get('invoiceID');
    if (invoiceId) {
      bank.txs.set(String(invoiceId), { invoiceId: String(invoiceId), amount: Number(form.get('amount')), secret: String(form.get('secret_hash')), status: 'NEW', id: `tx-${invoiceId}` });
    }
    return json({ access_token: 'TOKEN', expires_in: '1200', token_type: 'Bearer', scope: 'payment' });
  }
  const status = /check-status\/payment\/transaction\/(\d+)/.exec(url);
  if (status) {
    const tx = bank.txs.get(status[1]);
    if (!tx || tx.status === 'NEW') return json({ resultCode: '102', resultMessage: 'invoice not found', transaction: { invoiceID: status[1] } });
    return json({ resultCode: '100', resultMessage: 'SUCCESS', transaction: { id: tx.id, invoiceID: tx.invoiceId, amount: tx.amount, createdDate: new Date().toISOString(), statusName: tx.status, reference: 'REF1', approvalCode: 'A1', cardMask: '440043...0128', reason: tx.status === 'FAILED' ? 'Insufficient funds' : '' } });
  }
  const charge = /operation\/([^/]+)\/charge/.exec(url);
  if (charge) {
    bank.charges.push(charge[1]);
    for (const tx of bank.txs.values()) if (tx.id === charge[1]) tx.status = 'CHARGE';
    return json({});
  }
  const refund = /operation\/([^/]+)\/refund\?(.*)$/.exec(url);
  if (refund) {
    if (bank.failRefund) return json({ code: 100, message: 'rejected' }, 400);
    bank.refunds.push({ id: refund[1], amount: Number(new URLSearchParams(refund[2]).get('amount')) });
    return json({});
  }
  return json({ error: 'unexpected' }, 404);
}

let admin: SessionUser;
let manager: SessionUser;
beforeAll(async () => {
  useFakeIntegrationEnv();
  await resetCatalog();
});
beforeEach(async () => {
  await truncateAll();
  Object.assign(process.env, { EPAY_CLIENT_ID: 'test', EPAY_CLIENT_SECRET: 'test-secret', EPAY_TERMINAL_ID: '67e34d63-102f-4bd1-898e-370781d0074d', EPAY_MODE: 'test' });
  bank.txs.clear();
  bank.refunds = [];
  bank.charges = [];
  bank.failToken = false;
  bank.failRefund = false;
  resetEpayTokenCache();
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  admin = await makeStaff('ADMIN');
  manager = await makeStaff('MANAGER');
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ['EPAY_CLIENT_ID', 'EPAY_CLIENT_SECRET', 'EPAY_TERMINAL_ID', 'EPAY_MODE']) delete process.env[k];
});

const reload = (id: string) => db.booking.findUniqueOrThrow({ where: { id } });
const notify = (body: unknown) =>
  callback(new NextRequest('http://localhost:3000/api/payments/epay/callback', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

async function paidBookingViaCard(overrides: Record<string, unknown> = {}) {
  const b = await publicBooking(overrides); // Starter, 20 000 ₸
  const started = await startCardPayment(db, b.id, 'ru');
  const invoiceId = String(started.paymentObject.invoiceId);
  const tx = bank.txs.get(invoiceId)!;
  tx.status = 'CHARGE';
  await notify({ invoiceId, secret_hash: tx.secret, code: 'ok' });
  return { b, invoiceId, tx };
}

describe('starting a card payment', () => {
  it('creates a pending CARD attempt for the balance computed on the server and returns the bank page object', async () => {
    const b = await publicBooking();
    const res = await start(postJson(`/api/pay/${signPayToken(process.env.AUTH_SECRET!, b.id)}/start`, { lang: 'kk', amount: 1 }), {
      params: Promise.resolve({ token: signPayToken(process.env.AUTH_SECRET!, b.id) }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.scriptUrl).toBe('https://test-epay.epayment.kz/payform/payment-api.js');
    expect(body.paymentObject).toMatchObject({ amount: 20_000, currency: 'KZT', language: 'kaz', terminal: '67e34d63-102f-4bd1-898e-370781d0074d', auth: { access_token: 'TOKEN' } });
    expect(String(body.paymentObject.invoiceId)).toMatch(/^\d{14}$/);
    expect(body.paymentObject.postLink).toBe('http://localhost:3000/api/payments/epay/callback');
    const [payment] = await db.payment.findMany({ where: { bookingId: b.id } });
    expect(payment).toMatchObject({ method: 'CARD', status: 'PENDING', provider: 'halyk_epay', amount: 20_000 });
    // The secret sent to the bank is stored only as a hash.
    const secret = bank.txs.get(String(body.paymentObject.invoiceId))!.secret;
    expect(payment.providerSecretHash).not.toContain(secret);
    expect((await reload(b.id)).paymentStatus).toBe('UNPAID');
  });

  it('rejects a forged link, a cancelled booking and a fully paid one', async () => {
    const b = await publicBooking();
    const bad = await start(postJson(`/api/pay/${b.id}.forged/start`, {}), { params: Promise.resolve({ token: `${b.id}.${'A'.repeat(32)}` }) });
    expect(bad.status).toBe(404);
    await db.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
    await expect(startCardPayment(db, b.id, 'ru')).rejects.toMatchObject({ code: 'NOT_PAYABLE' });
    const { b: paid } = await paidBookingViaCard({ time: '15:00' });
    await expect(startCardPayment(db, paid.id, 'ru')).rejects.toMatchObject({ code: 'ALREADY_PAID' });
  });

  it('a bank outage marks the attempt failed and tells the visitor', async () => {
    const b = await publicBooking();
    bank.failToken = true;
    await expect(startCardPayment(db, b.id, 'ru')).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
    expect((await db.payment.findFirstOrThrow({ where: { bookingId: b.id } })).status).toBe('FAILED');
  });
});

describe('bank notification (postLink)', () => {
  it('records the money once, even when the bank repeats the notification', async () => {
    const { b, invoiceId, tx } = await paidBookingViaCard();
    expect(await reload(b.id)).toMatchObject({ paidAmount: 20_000, paymentStatus: 'PAID' });
    const payment = await db.payment.findFirstOrThrow({ where: { bookingId: b.id } });
    expect(payment).toMatchObject({ status: 'PAID', providerTransactionId: tx.id, reference: 'REF1' });
    expect(payment.note).toContain('•••• 0128');
    for (let i = 0; i < 3; i++) expect((await notify({ invoiceId, secret_hash: tx.secret, code: 'ok' })).status).toBe(200);
    expect((await reload(b.id)).paidAmount).toBe(20_000);
    expect(await db.payment.count({ where: { bookingId: b.id, status: 'PAID' } })).toBe(1);
    expect(await db.activityLog.count({ where: { action: 'payment.card_paid' } })).toBe(1);
  });

  it('a forged notification (wrong secret) changes nothing, and the body alone is never trusted', async () => {
    const b = await publicBooking();
    const started = await startCardPayment(db, b.id, 'ru');
    const invoiceId = String(started.paymentObject.invoiceId);
    expect((await notify({ invoiceId, secret_hash: 'guess', code: 'ok' })).status).toBe(403);
    // Correct secret but the bank has not charged anything → still unpaid.
    expect((await notify({ invoiceId, secret_hash: bank.txs.get(invoiceId)!.secret, code: 'ok' })).status).toBe(200);
    expect((await reload(b.id)).paymentStatus).toBe('UNPAID');
    expect((await notify({ invoiceId: '999999', secret_hash: 'x' })).status).toBe(200);
  });

  it('confirms a two-stage authorisation, and marks declined payments as failed', async () => {
    const b = await publicBooking();
    const started = await startCardPayment(db, b.id, 'ru');
    const tx = bank.txs.get(String(started.paymentObject.invoiceId))!;
    tx.status = 'AUTH';
    await notify({ invoiceId: tx.invoiceId, secret_hash: tx.secret });
    expect(bank.charges).toEqual([tx.id]);
    expect((await reload(b.id)).paymentStatus).toBe('PAID');

    const other = await publicBooking({ time: '15:00' });
    const s2 = await startCardPayment(db, other.id, 'ru');
    const tx2 = bank.txs.get(String(s2.paymentObject.invoiceId))!;
    tx2.status = 'FAILED';
    await notify({ invoiceId: tx2.invoiceId, secret_hash: tx2.secret, code: 'error' });
    expect(await db.payment.findFirstOrThrow({ where: { bookingId: other.id } })).toMatchObject({ status: 'FAILED' });
    expect((await reload(other.id)).paymentStatus).toBe('UNPAID');
  });

  it('a lost notification is picked up by the cron reconciliation; abandoned attempts expire', async () => {
    const b = await publicBooking();
    const started = await startCardPayment(db, b.id, 'ru');
    bank.txs.get(String(started.paymentObject.invoiceId))!.status = 'CHARGE';
    expect((await reconcileRecentCardPayments(db)).checked).toBe(1);
    expect((await reload(b.id)).paymentStatus).toBe('PAID');

    const other = await publicBooking({ time: '15:00' });
    await startCardPayment(db, other.id, 'ru');
    const attempt = await db.payment.findFirstOrThrow({ where: { bookingId: other.id } });
    await applyCardOutcome(db, attempt.id, { kind: 'pending' }, new Date(Date.now() + 2 * 3600_000));
    expect((await db.payment.findUniqueOrThrow({ where: { id: attempt.id } })).status).toBe('FAILED');
  });

  it("someone else's old transaction under the same invoice number is never counted as ours", async () => {
    const b = await publicBooking();
    const started = await startCardPayment(db, b.id, 'ru');
    const tx = bank.txs.get(String(started.paymentObject.invoiceId))!;
    tx.status = 'CHARGE';
    tx.amount = 10; // the bank returns a foreign 10 ₸ payment
    await notify({ invoiceId: tx.invoiceId, secret_hash: tx.secret });
    expect((await reload(b.id)).paymentStatus).toBe('UNPAID');
    expect(await db.payment.findFirstOrThrow({ where: { bookingId: b.id } })).toMatchObject({ status: 'FAILED' });
    expect(await db.activityLog.count({ where: { action: 'payment.card_mismatch' } })).toBe(1);
  });

  it('staff cannot mark a card payment as received by hand or reverse it', async () => {
    const b = await publicBooking();
    await startCardPayment(db, b.id, 'ru');
    const pending = await db.payment.findFirstOrThrow({ where: { bookingId: b.id } });
    await expect(settlePendingPayment(db, manager, { paymentId: pending.id, outcome: 'PAID' })).rejects.toThrow(/подтверждает банк/);
    const { b: paid } = await paidBookingViaCard({ time: '15:00' });
    const card = await db.payment.findFirstOrThrow({ where: { bookingId: paid.id, status: 'PAID' } });
    await expect(reversePayment(db, admin, { paymentId: card.id, reason: 'ошибочная операция' })).rejects.toThrow(/Вернуть на карту/);
  });
});

describe('refund to the card', () => {
  it('refunds through the bank once per request key and never more than was paid', async () => {
    const { b, tx } = await paidBookingViaCard();
    const card = await db.payment.findFirstOrThrow({ where: { bookingId: b.id, status: 'PAID' } });
    const key = '0c6f4b9e-1b8a-4c2e-9d5a-3f7e2a1b4c6d';
    const [first, second] = await Promise.all([
      refundCardPayment(db, admin, { paymentId: card.id, amount: 8_000, note: 'отмена за 30 ч', requestKey: key }),
      refundCardPayment(db, admin, { paymentId: card.id, amount: 8_000, note: 'отмена за 30 ч', requestKey: key }),
    ]);
    expect(first.payment.id).toBe(second.payment.id);
    expect(bank.refunds).toEqual([{ id: tx.id, amount: 8_000 }]);
    expect(await reload(b.id)).toMatchObject({ paidAmount: 12_000, paymentStatus: 'PARTIALLY_PAID' });
    await expect(
      refundCardPayment(db, admin, { paymentId: card.id, amount: 12_001, note: 'остаток', requestKey: '1c6f4b9e-1b8a-4c2e-9d5a-3f7e2a1b4c6d' }),
    ).rejects.toThrow(/не больше 12000/);
  });

  it('a refund the bank rejects is not recorded', async () => {
    const { b } = await paidBookingViaCard();
    const card = await db.payment.findFirstOrThrow({ where: { bookingId: b.id, status: 'PAID' } });
    bank.failRefund = true;
    await expect(
      refundCardPayment(db, admin, { paymentId: card.id, amount: 20_000, note: 'отмена', requestKey: '2c6f4b9e-1b8a-4c2e-9d5a-3f7e2a1b4c6d' }),
    ).rejects.toThrow(/Банк не провёл возврат/);
    expect(await reload(b.id)).toMatchObject({ paidAmount: 20_000, paymentStatus: 'PAID' });
    expect(await db.payment.count({ where: { bookingId: b.id, kind: 'REFUND' } })).toBe(0);
  });
});
