import 'server-only';
import { randomBytes } from 'node:crypto';
import type { Payment, PrismaClient } from '@prisma/client';
import { logActivity } from '@/lib/activity';
import { RuleError } from '@/lib/admin/errors';
import { lockBooking, recomputeBookingPayment } from '@/lib/admin/payments';
import { enqueuePurchase } from '@/lib/analytics/server/attribution-store';
import type { SessionUser } from '@/lib/auth/service';
import { safeEqual } from '@/lib/auth/tokens';
import { getAuthSecret, getSiteUrl } from '@/lib/env';
import { localizePath } from '@/lib/i18n';
import { getEffectiveIntegrationConfig } from '@/lib/integrations/effective';
import { log } from '@/lib/log';
import { bookingChangedJobs, enqueueJobs } from '@/lib/outbox/jobs';
import { formatBookingNumber } from '@/lib/public/schemas';
import {
  type EpayConfig,
  type EpayOutcome,
  epayCallbackSchema,
  epayDescription,
  hashEpaySecret,
  interpretEpayStatus,
  makeEpayInvoiceId,
  matchesAttempt,
  signPayToken,
} from './epay-core';
import { chargeEpayPayment, checkEpayStatus, getEpayConfig, getPaymentToken, refundEpayPayment } from './epay';

// Online card payments through Halyk ePay.
//
//   CRM "payment link" → /pay/<token> → POST /api/pay/<token>/start: a PENDING
//   CARD payment row + a payment token → the bank's payment page.
//   The bank reports via postLink (/api/payments/epay/callback). The callback is
//   only a hint: the secret is checked and the status is re-read from ePay
//   before any money is recorded. The same reconciliation also runs when the
//   visitor returns to /pay, from the CRM ("check with the bank") and from cron,
//   so a lost notification never loses a payment. Settling is idempotent.

export const CARD_PROVIDER = 'halyk_epay';
/** An unpaid attempt is abandoned after this long (the bank token lives ~20 minutes). */
const ATTEMPT_TTL_MS = 60 * 60 * 1000;
const PAYABLE_STATUSES = new Set(['REQUESTED', 'CONTACTED', 'PENDING_PAYMENT', 'CONFIRMED']);

export type CardErrorCode = 'NOT_CONFIGURED' | 'NOT_PAYABLE' | 'ALREADY_PAID' | 'PROVIDER_UNAVAILABLE';

export class CardPaymentError extends Error {
  constructor(public readonly code: CardErrorCode) {
    super(code);
  }
}

export function payPath(bookingId: string): string {
  return `/pay/${signPayToken(getAuthSecret(), bookingId)}`;
}

/** Link sent to the client, or null when card payments are not connected. */
export function cardPayUrl(bookingId: string, locale: 'RU' | 'KK' = 'RU'): string | null {
  return getEpayConfig() ? `${getSiteUrl()}${localizePath(payPath(bookingId), locale === 'KK' ? 'kk' : 'ru')}` : null;
}

function callbackUrl(): string {
  return `${getSiteUrl()}/api/payments/epay/callback`;
}

// ─── Starting a payment ───────────────────────────────────────────────────────

export interface StartedCardPayment {
  scriptUrl: string;
  /** Passed as is to `halyk.pay()` on the client. */
  paymentObject: Record<string, unknown>;
}

export async function startCardPayment(db: PrismaClient, bookingId: string, lang: 'ru' | 'kk'): Promise<StartedCardPayment> {
  const config = getEpayConfig();
  if (!config) throw new CardPaymentError('NOT_CONFIGURED');

  // An earlier attempt may already be paid — never take the money twice.
  await reconcileBookingCardPayments(db, bookingId, config).catch((error) => log.warn('card.reconcile_before_start_failed', { error }));

  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking || !PAYABLE_STATUSES.has(booking.status)) throw new CardPaymentError('NOT_PAYABLE');
  const due = booking.totalAmount - booking.paidAmount;
  if (due <= 0) throw new CardPaymentError('ALREADY_PAID');

  const [{ v }] = await db.$queryRaw<{ v: bigint }[]>`SELECT nextval('"EpayInvoiceSeq"') AS v`;
  const invoiceId = makeEpayInvoiceId(v);
  const secret = randomBytes(24).toString('base64url');
  const payment = await db.payment.create({
    data: {
      bookingId,
      kind: 'PAYMENT',
      amount: due,
      signedAmount: due,
      method: 'CARD',
      status: 'PENDING',
      provider: CARD_PROVIDER,
      providerInvoiceId: invoiceId,
      providerSecretHash: hashEpaySecret(secret),
      note: 'Онлайн-оплата картой (Halyk ePay)',
    },
  });
  await logActivity(db, { entityType: 'Booking', entityId: bookingId, action: 'payment.card_started', metadata: { paymentId: payment.id, invoiceId, amount: due } });

  let auth;
  try {
    auth = await getPaymentToken(config, { invoiceId, amount: due, secretHash: secret, postLink: callbackUrl(), failurePostLink: callbackUrl() });
  } catch (error) {
    log.error('card.token_failed', { error, invoiceId });
    await db.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', note: 'Банк не выдал токен оплаты' } });
    throw new CardPaymentError('PROVIDER_UNAVAILABLE');
  }

  const page = `${getSiteUrl()}${localizePath(payPath(bookingId), lang)}`;
  return {
    scriptUrl: config.urls.script,
    paymentObject: {
      invoiceId,
      backLink: `${page}?result=success`,
      failureBackLink: `${page}?result=failure`,
      postLink: callbackUrl(),
      failurePostLink: callbackUrl(),
      language: lang === 'kk' ? 'kaz' : 'rus',
      description: epayDescription(formatBookingNumber(booking.bookingNumber)),
      accountId: booking.clientId,
      terminal: config.terminalId,
      amount: due,
      currency: 'KZT',
      auth,
    },
  };
}

// ─── Settling ─────────────────────────────────────────────────────────────────

/** Applies the bank's verdict to one attempt. Idempotent: a settled attempt is never changed again. */
export async function applyCardOutcome(db: PrismaClient, paymentId: string, outcome: EpayOutcome, now = new Date()): Promise<{ changed: boolean; jobIds: string[] }> {
  if (outcome.kind === 'refunded' || outcome.kind === 'authorized') return { changed: false, jobIds: [] };
  return db.$transaction(async (tx) => {
    const found = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    await lockBooking(tx, found.bookingId);
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (payment.status === 'PAID') return { changed: false, jobIds: [] };

    if (outcome.kind === 'pending') {
      if (payment.status === 'PENDING' && now.getTime() - payment.createdAt.getTime() > ATTEMPT_TTL_MS) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', note: 'Не оплачено: срок оплаты истёк' } });
        return { changed: true, jobIds: [] };
      }
      return { changed: false, jobIds: [] };
    }

    if (outcome.kind === 'failed') {
      if (payment.status !== 'PENDING') return { changed: false, jobIds: [] };
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', note: `Оплата картой не прошла (${outcome.reason})`.slice(0, 1000) } });
      await logActivity(tx, { entityType: 'Booking', entityId: payment.bookingId, action: 'payment.card_failed', metadata: { paymentId: payment.id, reason: outcome.reason } });
      return { changed: true, jobIds: [] };
    }

    // Paid — but only money we can match to this attempt is recorded.
    if (!matchesAttempt(outcome, payment)) {
      log.error('card.foreign_transaction', { paymentId: payment.id, invoiceId: payment.providerInvoiceId, expected: payment.amount, bank: outcome.amount });
      if (payment.status === 'PENDING') {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', note: 'Банк вернул чужую транзакцию по этому номеру счёта — оплата не засчитана, проверьте в кабинете ePay' } });
      }
      await logActivity(tx, { entityType: 'Booking', entityId: payment.bookingId, action: 'payment.card_mismatch', metadata: { paymentId: payment.id, invoiceId: payment.providerInvoiceId } });
      return { changed: true, jobIds: [] };
    }
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'PAID',
        paidAt: now,
        amount: outcome.amount,
        signedAmount: outcome.amount,
        providerTransactionId: outcome.transactionId || null,
        reference: outcome.reference || null,
        note: `Онлайн-оплата картой (Halyk ePay)${outcome.cardLast4 ? `, карта •••• ${outcome.cardLast4}` : ''}`,
      },
    });
    const booking = await recomputeBookingPayment(tx, payment.bookingId);
    const overpaid = Math.max(0, booking.paidAmount - booking.totalAmount);
    await logActivity(tx, {
      entityType: 'Booking',
      entityId: payment.bookingId,
      action: 'payment.card_paid',
      metadata: { paymentId: payment.id, amount: outcome.amount, invoiceId: payment.providerInvoiceId, ...(overpaid ? { overpaid } : {}) },
    });
    // e.g. a card payment arrived after staff had already recorded a Kaspi payment.
    if (overpaid) log.error('card.overpaid', { paymentId: payment.id, overpaid });
    const jobIds = await enqueueJobs(tx, bookingChangedJobs(payment.bookingId, `payment:${payment.id}`, await getEffectiveIntegrationConfig(tx)));
    // Confirmed card payment → server-side "purchase" (same event_id as the payment page's browser event).
    jobIds.push(...(await enqueuePurchase(tx, payment.bookingId)));
    return { changed: true, jobIds };
  });
}

/** Reads the status of one attempt from ePay (confirming a two-stage authorisation) and applies it. */
async function reconcileOne(db: PrismaClient, payment: Payment, config: EpayConfig) {
  if (!payment.providerInvoiceId) return { changed: false, jobIds: [] as string[] };
  let outcome = interpretEpayStatus(await checkEpayStatus(config, payment.providerInvoiceId));
  if (outcome.kind === 'authorized' && outcome.transactionId && matchesAttempt(outcome, payment)) {
    await chargeEpayPayment(config, outcome.transactionId);
    outcome = interpretEpayStatus(await checkEpayStatus(config, payment.providerInvoiceId));
  }
  return applyCardOutcome(db, payment.id, outcome);
}

/** Checks every unsettled card attempt of a booking with the bank. */
export async function reconcileBookingCardPayments(db: PrismaClient, bookingId: string, config = getEpayConfig()): Promise<{ changed: boolean; jobIds: string[] }> {
  if (!config) return { changed: false, jobIds: [] };
  const open = await db.payment.findMany({ where: { bookingId, provider: CARD_PROVIDER, status: 'PENDING' }, orderBy: { createdAt: 'asc' } });
  let changed = false;
  const jobIds: string[] = [];
  for (const payment of open) {
    const r = await reconcileOne(db, payment, config);
    changed ||= r.changed;
    jobIds.push(...r.jobIds);
  }
  return { changed, jobIds };
}

/** Safety net for lost notifications (cron): attempts from the last 24 hours. */
export async function reconcileRecentCardPayments(db: PrismaClient, now = new Date()): Promise<{ checked: number; jobIds: string[] }> {
  const config = getEpayConfig();
  if (!config) return { checked: 0, jobIds: [] };
  const open = await db.payment.findMany({
    where: { provider: CARD_PROVIDER, status: 'PENDING', createdAt: { gt: new Date(now.getTime() - 24 * 3600_000) } },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });
  const jobIds: string[] = [];
  for (const payment of open) {
    try {
      jobIds.push(...(await reconcileOne(db, payment, config)).jobIds);
    } catch (error) {
      log.warn('card.reconcile_failed', { paymentId: payment.id, error });
    }
  }
  return { checked: open.length, jobIds };
}

// ─── Bank notification (postLink) ─────────────────────────────────────────────

export type CallbackResult = 'ok' | 'ignored' | 'forbidden';

export async function handleEpayCallback(db: PrismaClient, body: unknown): Promise<{ result: CallbackResult; jobIds: string[] }> {
  const config = getEpayConfig();
  const parsed = epayCallbackSchema.safeParse(body);
  if (!config || !parsed.success) return { result: 'ignored', jobIds: [] };
  const payment = await db.payment.findUnique({ where: { providerInvoiceId: parsed.data.invoiceId } });
  if (!payment || payment.provider !== CARD_PROVIDER) return { result: 'ignored', jobIds: [] };
  const secret = parsed.data.secret_hash ?? '';
  if (!payment.providerSecretHash || !safeEqual(hashEpaySecret(secret), payment.providerSecretHash)) {
    log.warn('card.callback_bad_secret', { paymentId: payment.id });
    return { result: 'forbidden', jobIds: [] };
  }
  const r = await reconcileOne(db, payment, config);
  return { result: 'ok', jobIds: r.jobIds };
}

// ─── Refund to the card (OWNER / ADMIN) ───────────────────────────────────────

/**
 * Refunds (part of) a card payment through ePay, then records the REFUND entry.
 * The booking row stays locked for the whole operation and the request key is
 * checked under that lock, so a double submit cannot send two refunds to the bank.
 */
export async function refundCardPayment(
  db: PrismaClient,
  actor: SessionUser,
  input: { paymentId: string; amount: number; note: string; requestKey: string },
) {
  const config = getEpayConfig();
  if (!config) throw new RuleError('Оплата картой (Halyk ePay) не подключена');
  if (!Number.isInteger(input.amount) || input.amount < 10) throw new RuleError('Сумма возврата на карту — целое число не меньше 10 ₸');
  const note = input.note.trim();
  if (note.length < 3) throw new RuleError('Укажите причину возврата');
  if (!/^[0-9a-f-]{36}$/i.test(input.requestKey)) throw new RuleError('Обновите страницу и повторите');

  return db.$transaction(
    async (tx) => {
      const original = await tx.payment.findUnique({ where: { id: input.paymentId } });
      if (!original) throw new RuleError('Платёж не найден');
      const booking = await lockBooking(tx, original.bookingId);
      const replay = await tx.payment.findUnique({ where: { requestKey: input.requestKey } });
      if (replay) return { payment: replay, booking, jobIds: [] as string[], duplicate: true as const };
      if (original.provider !== CARD_PROVIDER || original.kind !== 'PAYMENT' || original.status !== 'PAID' || !original.providerTransactionId) {
        throw new RuleError('Вернуть на карту можно только проведённую оплату картой');
      }
      const refunded = await tx.payment.aggregate({
        where: { bookingId: booking.id, kind: 'REFUND', status: 'PAID', provider: CARD_PROVIDER, providerTransactionId: original.providerTransactionId },
        _sum: { amount: true },
      });
      const left = original.amount - (refunded._sum.amount ?? 0);
      if (input.amount > left) throw new RuleError('rule.cardRefundMax', { left });
      if (input.amount > booking.paidAmount) throw new RuleError('rule.refundTooMuch', { paid: booking.paidAmount });

      try {
        await refundEpayPayment(config, original.providerTransactionId, input.amount, input.requestKey);
      } catch (error) {
        log.error('card.refund_failed', { paymentId: original.id, error });
        throw new RuleError('Банк не провёл возврат. Попробуйте позже или проверьте в кабинете Halyk ePay.');
      }
      const refund = await tx.payment.create({
        data: {
          bookingId: booking.id,
          kind: 'REFUND',
          amount: input.amount,
          signedAmount: -input.amount,
          method: 'CARD',
          status: 'PAID',
          provider: CARD_PROVIDER,
          providerTransactionId: original.providerTransactionId,
          reference: original.reference,
          note,
          paidAt: new Date(),
          requestKey: input.requestKey,
          recordedById: actor.id,
        },
      });
      const updated = await recomputeBookingPayment(tx, booking.id);
      await logActivity(tx, {
        userId: actor.id,
        entityType: 'Booking',
        entityId: booking.id,
        action: 'payment.card_refund',
        metadata: { paymentId: refund.id, refunds: original.id, amount: input.amount, reason: note },
      });
      const jobIds = await enqueueJobs(tx, bookingChangedJobs(booking.id, `payment:${refund.id}`, await getEffectiveIntegrationConfig(tx)));
      return { payment: refund, booking: updated, jobIds };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}
