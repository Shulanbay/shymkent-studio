// Halyk Bank ePay — pure helpers (no network, no database), shared by the
// server client (lib/payments/epay.ts), the payment flow and tests.
// Docs: https://epayment.kz/docs (payment page, transaction status, refund).

import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';

export type EpayMode = 'test' | 'production';

export interface EpayUrls {
  oauth: string;
  api: string;
  script: string;
}

export const EPAY_URLS: Record<EpayMode, EpayUrls> = {
  test: {
    oauth: 'https://test-epay-oauth.epayment.kz/oauth2/token',
    api: 'https://test-epay-api.epayment.kz',
    script: 'https://test-epay.epayment.kz/payform/payment-api.js',
  },
  production: {
    oauth: 'https://epay-oauth.homebank.kz/oauth2/token',
    api: 'https://epay-api.homebank.kz',
    script: 'https://epay.homebank.kz/payform/payment-api.js',
  },
};

/** Script hosts the payment page may load (both, so switching modes needs no CSP change). */
export const EPAY_SCRIPT_ORIGINS = ['https://epay.homebank.kz', 'https://test-epay.epayment.kz'];

export interface EpayConfig {
  mode: EpayMode;
  clientId: string;
  clientSecret: string;
  terminalId: string;
  urls: EpayUrls;
}

/** ePay credentials from the environment, or null when card payments are not connected. */
export function epayConfigFrom(env: Record<string, string | undefined>): EpayConfig | null {
  const clientId = env.EPAY_CLIENT_ID?.trim();
  const clientSecret = env.EPAY_CLIENT_SECRET?.trim();
  const terminalId = env.EPAY_TERMINAL_ID?.trim();
  if (!clientId || !clientSecret || !terminalId) return null;
  const mode: EpayMode = env.EPAY_MODE?.trim() === 'production' ? 'production' : 'test';
  return { mode, clientId, clientSecret, terminalId, urls: EPAY_URLS[mode] };
}

/** ePay invoice numbers are digits only (6–15). */
export function isEpayInvoiceId(value: string): boolean {
  return /^\d{6,15}$/.test(value);
}

/**
 * Invoice number for a new attempt: Unix seconds + the last four digits of our
 * sequence (14 digits). ePay rejects a number the terminal has seen before, and
 * short sequential numbers are long taken on shared/test terminals.
 */
export function makeEpayInvoiceId(sequence: bigint | number, now = new Date()): string {
  const seconds = Math.floor(now.getTime() / 1000);
  return `${seconds}${String(BigInt(sequence) % 10000n).padStart(4, '0')}`;
}

/** The per-payment secret is stored only as a hash; ePay echoes the secret back in postLink. */
export function hashEpaySecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

// ─── Link for the client ──────────────────────────────────────────────────────

/** Signed, unguessable token for /pay/<token>: `<bookingId>.<hmac>`. */
export function signPayToken(authSecret: string, bookingId: string): string {
  const mac = createHmac('sha256', authSecret).update(`pay:${bookingId}`).digest('base64url').slice(0, 32);
  return `${bookingId}.${mac}`;
}

export function verifyPayToken(authSecret: string, token: string): string | null {
  const m = /^([a-z0-9]{10,40})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const expected = signPayToken(authSecret, m[1]);
  if (expected.length !== token.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0 ? m[1] : null;
}

// ─── Notifications and status ─────────────────────────────────────────────────

/** postLink / failurePostLink body. Only the fields we use; everything else is ignored. */
export const epayCallbackSchema = z.object({
  invoiceId: z.union([z.string(), z.number()]).transform(String),
  secret_hash: z.string().optional(),
  code: z.string().optional(),
  reasonCode: z.union([z.string(), z.number()]).optional(),
});
export type EpayCallback = z.infer<typeof epayCallbackSchema>;

export const epayStatusSchema = z.object({
  resultCode: z.union([z.string(), z.number()]).transform(String),
  resultMessage: z.string().optional(),
  transaction: z
    .object({
      id: z.string().optional().default(''),
      invoiceID: z.string().optional(),
      amount: z.number().optional().default(0),
      createdDate: z.string().optional().default(''),
      currency: z.string().optional(),
      statusName: z.string().optional().default(''),
      reference: z.string().optional().default(''),
      approvalCode: z.string().optional().default(''),
      cardMask: z.string().optional().default(''),
      reason: z.string().optional().default(''),
    })
    .optional(),
});
export type EpayStatus = z.infer<typeof epayStatusSchema>;

export type EpayOutcome =
  | { kind: 'paid'; transactionId: string; amount: number; reference: string; cardLast4: string; createdAt: Date | null }
  | { kind: 'authorized'; transactionId: string; amount: number; createdAt: Date | null }
  | { kind: 'failed'; reason: string }
  | { kind: 'refunded' }
  | { kind: 'pending' };

const FAILED_STATUSES = new Set(['FAILED', 'REJECT', 'REJECTED', 'CANCEL', 'CANCELED', 'CANCELLED', 'DECLINE', 'DECLINED', 'EXPIRED']);

/**
 * Interprets the transaction status returned by ePay. Money counts as received
 * only on CHARGE (one-stage terminals charge immediately; two-stage ones stop
 * at AUTH and must be confirmed). Unknown / not-yet-created → pending.
 */
export function interpretEpayStatus(status: EpayStatus): EpayOutcome {
  const tx = status.transaction;
  if (status.resultCode !== '100' || !tx) return { kind: 'pending' };
  const name = tx.statusName.toUpperCase();
  const created = tx.createdDate ? new Date(tx.createdDate) : null;
  const createdAt = created && !Number.isNaN(created.getTime()) && created.getUTCFullYear() > 2000 ? created : null;
  if (name === 'CHARGE' || name === 'CHARGED') {
    return { kind: 'paid', transactionId: tx.id, amount: Math.round(tx.amount), reference: tx.reference || tx.approvalCode, cardLast4: last4(tx.cardMask), createdAt };
  }
  if (name === 'AUTH' || name === 'AUTHORIZED') return { kind: 'authorized', transactionId: tx.id, amount: Math.round(tx.amount), createdAt };
  if (name === 'REFUND' || name === 'REFUNDED') return { kind: 'refunded' };
  if (FAILED_STATUSES.has(name) || /^(CANCEL|REJECT|FAIL|DECLIN)/.test(name)) return { kind: 'failed', reason: name };
  return { kind: 'pending' };
}

/** Only the last four digits of a masked card number are kept ("440043...0128" → "0128"). */
export function last4(mask: string): string {
  const digits = mask.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : '';
}

/** Payment description shown on the bank page (≤ 125 bytes). */
export function epayDescription(bookingNumber: string): string {
  return `SHYMKENT STUDIO ${bookingNumber}`.slice(0, 120);
}

/**
 * Does the bank's transaction belong to our attempt? It must be for the same
 * amount and must not predate the attempt (a reused invoice number on the bank
 * side would otherwise count someone else's payment as ours).
 */
export function matchesAttempt(outcome: { amount: number; createdAt: Date | null }, attempt: { amount: number; createdAt: Date }): boolean {
  if (outcome.amount !== attempt.amount) return false;
  if (outcome.createdAt && outcome.createdAt.getTime() < attempt.createdAt.getTime() - 10 * 60_000) return false;
  return true;
}
