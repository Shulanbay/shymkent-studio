// Environment validation. Pure module: used at server start (instrumentation.ts),
// by `npm run env:check`, and by tests. Never prints secret values.

import { ID_PATTERNS } from './analytics/config';

export interface EnvReport {
  errors: string[];
  warnings: string[];
  /** Optional integrations that are fully configured. */
  integrations: { email: boolean; calendar: boolean; sheets: boolean; cardPayments: boolean };
}

const PLACEHOLDERS = [/^change[-_ ]?me/i, /^your[-_]/i, /^x{4,}/i, /^secret$/i, /^password$/i, /^test$/i, /replace/i, /example/i];

function isWeakSecret(value: string): boolean {
  return PLACEHOLDERS.some((re) => re.test(value)) || new Set(value).size < 10;
}

function parseUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isLocalHost(url: URL): boolean {
  return ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.local');
}

const filled = (value: string | undefined) => Boolean(value && value.trim());

/**
 * `production` = the app serves real visitors (NODE_ENV=production and not a
 * local E2E/verification run, see APP_ENV). Stricter rules apply there.
 */
export function validateEnv(env: NodeJS.ProcessEnv = process.env): EnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = env.NODE_ENV === 'production' && env.APP_ENV !== 'local';

  // ─── Database ───────────────────────────────────────────────────────────────
  const db = parseUrl(env.DATABASE_URL);
  if (!filled(env.DATABASE_URL)) errors.push('DATABASE_URL is required (PostgreSQL connection string).');
  else if (!db || !/^postgres(ql)?:$/.test(db.protocol)) errors.push('DATABASE_URL must be a postgresql:// URL.');

  // ─── Auth ───────────────────────────────────────────────────────────────────
  const secret = env.AUTH_SECRET ?? '';
  if (!filled(secret)) errors.push('AUTH_SECRET is required (≥ 32 random characters).');
  else if (secret.length < 32) errors.push('AUTH_SECRET must be at least 32 characters long.');
  else if (production && isWeakSecret(secret)) errors.push('AUTH_SECRET looks like a placeholder; generate a random value.');

  const authUrl = parseUrl(env.AUTH_URL);
  const siteUrl = parseUrl(env.NEXT_PUBLIC_SITE_URL);
  if (filled(env.AUTH_URL) && !authUrl) errors.push('AUTH_URL is not a valid URL.');
  if (filled(env.NEXT_PUBLIC_SITE_URL) && !siteUrl) errors.push('NEXT_PUBLIC_SITE_URL is not a valid URL.');
  if (production) {
    if (!authUrl) errors.push('AUTH_URL is required in production (e.g. https://shymkent.studio).');
    else if (authUrl.protocol !== 'https:' || isLocalHost(authUrl)) errors.push('AUTH_URL must be a public https:// address in production.');
    if (!siteUrl) errors.push('NEXT_PUBLIC_SITE_URL is required in production (e.g. https://shymkent.studio).');
    else if (siteUrl.protocol !== 'https:' || isLocalHost(siteUrl)) errors.push('NEXT_PUBLIC_SITE_URL must be a public https:// address in production.');
    if (authUrl && siteUrl && authUrl.origin !== siteUrl.origin) {
      warnings.push('AUTH_URL and NEXT_PUBLIC_SITE_URL point to different origins; links in emails and cookies use AUTH_URL.');
    }
    if (filled(env.OWNER_INITIAL_PASSWORD)) {
      warnings.push('OWNER_INITIAL_PASSWORD is still set; remove it after the first login.');
    }
  }

  // ─── Cron / outbox ──────────────────────────────────────────────────────────
  const cron = env.CRON_SECRET ?? '';
  if (filled(cron) && cron.length < 32) errors.push('CRON_SECRET must be at least 32 characters long.');
  else if (filled(cron) && production && isWeakSecret(cron)) errors.push('CRON_SECRET looks like a placeholder; generate a random value.');
  if (production && !filled(cron)) errors.push('CRON_SECRET is required in production (retries of emails / Calendar / Sheets run via /api/cron/outbox).');
  if (filled(cron) && cron === secret) errors.push('CRON_SECRET must differ from AUTH_SECRET.');
  const office = env.OFFICE_API_TOKEN ?? '';
  if (filled(office) && office.length < 32) errors.push('OFFICE_API_TOKEN must be at least 32 characters long.');
  if (filled(office) && (office === secret || office === cron)) errors.push('OFFICE_API_TOKEN must differ from AUTH_SECRET and CRON_SECRET.');
  for (const name of ['OUTBOX_INTERVAL_SECONDS', 'OUTBOX_RETENTION_DAYS', 'SMTP_PORT', 'TRUSTED_PROXY_COUNT'] as const) {
    if (filled(env[name]) && !/^\d+$/.test(env[name]!.trim())) errors.push(`${name} must be a whole number.`);
  }

  // ─── Email ──────────────────────────────────────────────────────────────────
  const smtpParts = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'].filter((k) => filled(env[k]));
  if (smtpParts.length > 0 && smtpParts.length < 3) {
    errors.push('SMTP is partly configured: set SMTP_HOST, SMTP_USER and SMTP_PASSWORD together (or none).');
  }
  if (filled(env.GMAIL_USER) !== filled(env.GMAIL_APP_PASSWORD)) {
    errors.push('Gmail is partly configured: set GMAIL_USER and GMAIL_APP_PASSWORD together (or none).');
  }
  const email = smtpParts.length === 3 || (filled(env.GMAIL_USER) && filled(env.GMAIL_APP_PASSWORD));
  if (email && !filled(env.ADMIN_NOTIFICATION_EMAIL) && !filled(env.NEXT_PUBLIC_EMAIL)) {
    warnings.push('Email is configured but ADMIN_NOTIFICATION_EMAIL is empty: staff will not be notified about new requests.');
  }
  if (production && !email) warnings.push('No email provider configured: clients and staff receive no emails.');

  // ─── Google ─────────────────────────────────────────────────────────────────
  if (filled(env.GOOGLE_CLIENT_ID) !== filled(env.GOOGLE_CLIENT_SECRET)) {
    errors.push('Google OAuth is partly configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together.');
  }
  if (filled(env.GOOGLE_CALENDAR_ID) && !(filled(env.GOOGLE_CLIENT_ID) && filled(env.GOOGLE_CLIENT_SECRET))) {
    errors.push('GOOGLE_CALENDAR_ID is set but GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing.');
  }
  const calendar = filled(env.GOOGLE_CLIENT_ID) && filled(env.GOOGLE_CLIENT_SECRET) && filled(env.GOOGLE_CALENDAR_ID);
  const sheetsUrl = parseUrl(env.GOOGLE_APPS_SCRIPT_URL);
  if (filled(env.GOOGLE_APPS_SCRIPT_URL) && (!sheetsUrl || sheetsUrl.protocol !== 'https:')) {
    errors.push('GOOGLE_APPS_SCRIPT_URL must be an https:// Apps Script web-app URL.');
  }

  // ─── Card payments (Halyk ePay) ──────────────────────────────────────────────
  const epayParts = ['EPAY_CLIENT_ID', 'EPAY_CLIENT_SECRET', 'EPAY_TERMINAL_ID'].filter((k) => filled(env[k]));
  if (epayParts.length > 0 && epayParts.length < 3) {
    errors.push('Halyk ePay is partly configured: set EPAY_CLIENT_ID, EPAY_CLIENT_SECRET and EPAY_TERMINAL_ID together (or none).');
  }
  if (filled(env.EPAY_MODE) && !['test', 'production'].includes(env.EPAY_MODE!.trim())) errors.push('EPAY_MODE must be "test" or "production".');
  const cardPayments = epayParts.length === 3;
  if (cardPayments && production && env.EPAY_MODE?.trim() !== 'production') {
    warnings.push('Halyk ePay runs in TEST mode (EPAY_MODE is not "production"): card payments are not real.');
  }

  // ─── Analytics / advertising (all optional) ─────────────────────────────────
  for (const [key, re] of Object.entries(ID_PATTERNS)) {
    if (filled(env[key]) && !re.test(env[key]!.trim())) errors.push(`${key} has an unexpected format (see .env.example / ANALYTICS_SETUP.md).`);
  }
  if (filled(env.PINTEREST_AD_ACCOUNT_ID) && !/^\d{6,20}$/.test(env.PINTEREST_AD_ACCOUNT_ID!.trim())) errors.push('PINTEREST_AD_ACCOUNT_ID must be the numeric ad account id.');
  const needs: [string, string][] = [
    ['META_CAPI_ACCESS_TOKEN', 'NEXT_PUBLIC_META_PIXEL_ID'],
    ['TIKTOK_EVENTS_API_ACCESS_TOKEN', 'NEXT_PUBLIC_TIKTOK_PIXEL_ID'],
    ['REDDIT_CONVERSIONS_ACCESS_TOKEN', 'NEXT_PUBLIC_REDDIT_PIXEL_ID'],
    ['GA4_API_SECRET', 'NEXT_PUBLIC_GA4_MEASUREMENT_ID'],
    ['PINTEREST_CONVERSIONS_ACCESS_TOKEN', 'NEXT_PUBLIC_PINTEREST_TAG_ID'],
    ['PINTEREST_CONVERSIONS_ACCESS_TOKEN', 'PINTEREST_AD_ACCOUNT_ID'],
  ];
  for (const [token, id] of needs) if (filled(env[token]) && !filled(env[id])) warnings.push(`${token} is set but ${id} is empty: server-side conversions for it are off.`);
  const xKeys = ['X_ADS_CONSUMER_KEY', 'X_ADS_CONSUMER_SECRET', 'X_ADS_ACCESS_TOKEN', 'X_ADS_ACCESS_TOKEN_SECRET'].filter((k) => filled(env[k]));
  if (xKeys.length > 0 && xKeys.length < 4) errors.push('X Conversion API is partly configured: set all four X_ADS_* keys (or none).');
  for (const key of Object.keys(env)) {
    if (/^NEXT_PUBLIC_.*(TOKEN|SECRET|PASSWORD)/.test(key) && filled(env[key])) errors.push(`${key}: secrets must never use the NEXT_PUBLIC_ prefix (it is sent to browsers).`);
  }
  if (production && (filled(env.META_TEST_EVENT_CODE) || filled(env.TIKTOK_TEST_EVENT_CODE) || filled(env.REDDIT_TEST_ID))) {
    warnings.push('A test event code (META_TEST_EVENT_CODE / TIKTOK_TEST_EVENT_CODE / REDDIT_TEST_ID) is set: server conversions go to the test view, not to real reports. Remove it after testing.');
  }

  if (production && env.INTEGRATIONS_DRY_RUN === 'true') {
    warnings.push('INTEGRATIONS_DRY_RUN=true: no real emails / Calendar / Sheets calls are made (staging mode).');
  }

  return { errors, warnings, integrations: { email, calendar, sheets: Boolean(sheetsUrl), cardPayments } };
}

/** Throws one readable error listing every problem (used at server start). */
export function assertValidEnv(env: NodeJS.ProcessEnv = process.env): EnvReport {
  const report = validateEnv(env);
  if (report.errors.length) {
    throw new Error(`Invalid environment configuration:\n  - ${report.errors.join('\n  - ')}\nSee .env.example and docs/DEPLOYMENT.md.`);
  }
  return report;
}
