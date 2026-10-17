import { describe, expect, it } from 'vitest';
import {
  EPAY_URLS,
  epayCallbackSchema,
  epayConfigFrom,
  epayDescription,
  hashEpaySecret,
  interpretEpayStatus,
  isEpayInvoiceId,
  last4,
  makeEpayInvoiceId,
  matchesAttempt,
  signPayToken,
  verifyPayToken,
} from '@/lib/payments/epay-core';
import { validateEnv } from '@/lib/env-schema';

const SECRET = 'x'.repeat(48);
const status = (statusName: string, extra: Record<string, unknown> = {}, resultCode = '100') => ({
  resultCode,
  transaction: { id: 'tx-1', amount: 20000, createdDate: '2026-09-28T12:00:00+05:00', statusName, reference: 'R1', approvalCode: 'A1', cardMask: '440043...0128', reason: '', ...extra },
});

describe('Halyk ePay configuration', () => {
  it('is off unless all three credentials are set; test mode unless EPAY_MODE=production', () => {
    expect(epayConfigFrom({})).toBeNull();
    expect(epayConfigFrom({ EPAY_CLIENT_ID: 'a', EPAY_CLIENT_SECRET: 'b' })).toBeNull();
    const test = epayConfigFrom({ EPAY_CLIENT_ID: 'a', EPAY_CLIENT_SECRET: 'b', EPAY_TERMINAL_ID: 't' })!;
    expect(test.mode).toBe('test');
    expect(test.urls).toEqual(EPAY_URLS.test);
    expect(epayConfigFrom({ EPAY_CLIENT_ID: 'a', EPAY_CLIENT_SECRET: 'b', EPAY_TERMINAL_ID: 't', EPAY_MODE: 'production' })!.urls.api).toBe('https://epay-api.homebank.kz');
  });

  it('env validation rejects a half configuration and warns about test mode in production', () => {
    const base = { DATABASE_URL: 'postgresql://u:p@localhost/db', AUTH_SECRET: 'k'.repeat(40), NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    expect(validateEnv({ ...base, EPAY_CLIENT_ID: 'a' }).errors.join()).toMatch(/partly configured/);
    expect(validateEnv({ ...base, EPAY_CLIENT_ID: 'a', EPAY_CLIENT_SECRET: 'b', EPAY_TERMINAL_ID: 't', EPAY_MODE: 'live' }).errors.join()).toMatch(/EPAY_MODE/);
    const full = validateEnv({ ...base, EPAY_CLIENT_ID: 'a', EPAY_CLIENT_SECRET: 'b', EPAY_TERMINAL_ID: 't' });
    expect(full.integrations.cardPayments).toBe(true);
  });
});

describe('payment link token', () => {
  it('round-trips and rejects forgeries', () => {
    const token = signPayToken(SECRET, 'clabc123def456ghi789');
    expect(verifyPayToken(SECRET, token)).toBe('clabc123def456ghi789');
    expect(verifyPayToken('y'.repeat(48), token)).toBeNull();
    expect(verifyPayToken(SECRET, token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).toBeNull();
    expect(verifyPayToken(SECRET, 'clotherbooking0000000.' + token.split('.')[1])).toBeNull();
    expect(verifyPayToken(SECRET, '../../etc')).toBeNull();
  });
});

describe('bank status → ledger outcome', () => {
  it('money counts only on CHARGE', () => {
    expect(interpretEpayStatus(status('CHARGE'))).toEqual({
      kind: 'paid',
      transactionId: 'tx-1',
      amount: 20000,
      reference: 'R1',
      cardLast4: '0128',
      createdAt: new Date('2026-09-28T07:00:00Z'),
    });
    expect(interpretEpayStatus(status('AUTH'))).toMatchObject({ kind: 'authorized', transactionId: 'tx-1' });
    expect(interpretEpayStatus(status('FAILED', { reason: 'Insufficient funds' }))).toEqual({ kind: 'failed', reason: 'FAILED' });
    expect(interpretEpayStatus(status('CANCEL'))).toMatchObject({ kind: 'failed' });
    expect(interpretEpayStatus(status('CANCEL_OLD', { reason: 'Successfully' }))).toEqual({ kind: 'failed', reason: 'CANCEL_OLD' });
    expect(interpretEpayStatus(status('REFUND'))).toEqual({ kind: 'refunded' });
    expect(interpretEpayStatus(status('NEW'))).toEqual({ kind: 'pending' });
    // "invoice not found" (the visitor has not paid yet) is not a failure.
    expect(interpretEpayStatus(status('', {}, '102'))).toEqual({ kind: 'pending' });
  });

  it('keeps only the last four card digits and a short description', () => {
    expect(last4('440043...0128')).toBe('0128');
    expect(last4('')).toBe('');
    expect(Buffer.byteLength(epayDescription('SS-00001'))).toBeLessThanOrEqual(125);
  });

  it('never counts a transaction that is not ours (other amount, or created before the attempt)', () => {
    const attempt = { amount: 20000, createdAt: new Date('2026-09-28T07:00:00Z') };
    const paid = interpretEpayStatus(status('CHARGE')) as { amount: number; createdAt: Date | null };
    expect(matchesAttempt(paid, attempt)).toBe(true);
    expect(matchesAttempt({ ...paid, amount: 10 }, attempt)).toBe(false);
    // Real case from the shared test terminal: invoice 100011 belongs to a 2023 payment.
    expect(matchesAttempt({ amount: 20000, createdAt: new Date('2023-08-28T10:36:20Z') }, attempt)).toBe(false);
  });

  it('invoice numbers are unique 14-digit values; secrets are stored hashed', () => {
    const id = makeEpayInvoiceId(123456n, new Date('2026-09-28T07:00:00Z'));
    expect(id).toBe('17905788003456');
    expect(isEpayInvoiceId(id)).toBe(true);
    expect(makeEpayInvoiceId(1n, new Date('2026-09-28T07:00:00Z'))).toMatch(/0001$/);
    expect(isEpayInvoiceId('100001')).toBe(true);
    expect(isEpayInvoiceId('12345')).toBe(false);
    expect(isEpayInvoiceId('10000a')).toBe(false);
    expect(hashEpaySecret('s')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEpaySecret('s')).not.toBe('s');
  });

  it('parses the postLink body (numeric invoice ids too) and ignores extra fields', () => {
    expect(epayCallbackSchema.parse({ invoiceId: 100001, secret_hash: 'h', code: 'ok', cardMask: '4400...', amount: 5 })).toEqual({ invoiceId: '100001', secret_hash: 'h', code: 'ok' });
    expect(epayCallbackSchema.safeParse({}).success).toBe(false);
  });
});
