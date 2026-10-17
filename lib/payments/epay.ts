import 'server-only';
import { z } from 'zod';
import { type EpayConfig, type EpayStatus, epayConfigFrom, epayStatusSchema } from './epay-core';

// Halyk Bank ePay HTTP client. Secrets never leave the server and are never logged.

const TIMEOUT_MS = 15_000;

export class EpayError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

export function getEpayConfig(env: NodeJS.ProcessEnv = process.env): EpayConfig | null {
  return epayConfigFrom(env);
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.union([z.string(), z.number()]).optional() });
export type EpayToken = z.infer<typeof tokenSchema> & { token_type?: string; scope?: string; refresh_token?: string };

async function requestToken(config: EpayConfig, fields: Record<string, string>): Promise<EpayToken> {
  const form = new FormData();
  for (const [k, v] of Object.entries({ grant_type: 'client_credentials', client_id: config.clientId, client_secret: config.clientSecret, terminal: config.terminalId, ...fields })) {
    form.set(k, v);
  }
  const res = await fetch(config.urls.oauth, { method: 'POST', body: form, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
  const body = (await res.json().catch(() => null)) as unknown;
  const parsed = tokenSchema.safeParse(body);
  if (!res.ok || !parsed.success) throw new EpayError('ePay token request failed', res.status);
  return body as EpayToken;
}

/**
 * Token for one payment: bound to the invoice, amount and callback URLs. The
 * whole token object is handed to the bank's payment page (`auth`).
 */
export function getPaymentToken(
  config: EpayConfig,
  p: { invoiceId: string; amount: number; secretHash: string; postLink: string; failurePostLink: string },
): Promise<EpayToken> {
  return requestToken(config, {
    scope: 'payment',
    invoiceID: p.invoiceId,
    secret_hash: p.secretHash,
    amount: String(p.amount),
    currency: 'KZT',
    postLink: p.postLink,
    failurePostLink: p.failurePostLink,
  });
}

let apiToken: { value: string; expiresAt: number; key: string } | null = null;

/** Token for server-to-server calls (status, confirm, refund); cached until shortly before expiry. */
async function getApiToken(config: EpayConfig): Promise<string> {
  const key = `${config.mode}:${config.clientId}:${config.terminalId}`;
  if (apiToken && apiToken.key === key && apiToken.expiresAt > Date.now()) return apiToken.value;
  const token = await requestToken(config, { scope: 'webapi usermanagement email_send verification statement statistics payment' });
  const ttl = Math.max(60, Number(token.expires_in ?? 600) - 60) * 1000;
  apiToken = { value: token.access_token, expiresAt: Date.now() + ttl, key };
  return token.access_token;
}

async function api(config: EpayConfig, method: 'GET' | 'POST', path: string): Promise<{ status: number; body: unknown }> {
  const token = await getApiToken(config);
  const res = await fetch(`${config.urls.api}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

/** Authoritative transaction status of an invoice (never trust the callback body alone). */
export async function checkEpayStatus(config: EpayConfig, invoiceId: string): Promise<EpayStatus> {
  const { status, body } = await api(config, 'GET', `/check-status/payment/transaction/${encodeURIComponent(invoiceId)}`);
  const parsed = epayStatusSchema.safeParse(body);
  if (!parsed.success) throw new EpayError('ePay status response not understood', status);
  return parsed.data;
}

/** Confirms an authorised (two-stage) payment in full. */
export async function chargeEpayPayment(config: EpayConfig, transactionId: string): Promise<void> {
  const { status } = await api(config, 'POST', `/operation/${encodeURIComponent(transactionId)}/charge`);
  if (status !== 200) throw new EpayError('ePay charge failed', status);
}

/** Full or partial refund of a charged payment (minimum 10 ₸). */
export async function refundEpayPayment(config: EpayConfig, transactionId: string, amount: number, externalId: string): Promise<void> {
  const q = new URLSearchParams({ amount: String(amount), externalID: externalId });
  const { status, body } = await api(config, 'POST', `/operation/${encodeURIComponent(transactionId)}/refund?${q}`);
  if (status !== 200) {
    const message = (body as { message?: string } | null)?.message;
    throw new EpayError(`ePay refund failed${message ? `: ${message}` : ''}`, status);
  }
}

/** For tests: forget the cached API token. */
export function resetEpayTokenCache() {
  apiToken = null;
}
