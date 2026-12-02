// Tracking codes managed by the marketer in the CRM (Пиксели и коды).
// Pure module: schemas and the merge with environment variables. A value set
// in the CRM wins; the environment variable is the fallback.
//
// Server tokens (Conversions APIs) are stored separately and encrypted
// (lib/marketing/tracking-store.ts) and are never sent back to the browser.

import { z } from 'zod';
import { ID_PATTERNS, publicAnalyticsConfig, serverAnalyticsConfig, type PublicAnalyticsConfig, type ServerAnalyticsConfig } from '../analytics/config';
import type { GoogleAdsKey, XEventKey } from '../analytics/events';

export const SETTING_KEY_TRACKING = 'marketing_tracking';
export const SETTING_KEY_TRACKING_SECRETS = 'marketing_tracking_secrets';
export const TRACKING_CACHE_TAG = 'tracking';

const opt = (re: RegExp, message: string) =>
  z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => v || undefined)
    .refine((v) => v === undefined || re.test(v), { message });

const LABEL_RE = /^[\w-]{4,40}$/;
const X_EVENT_RE = /^tw-[a-z0-9]{4,10}-[a-z0-9]{4,10}$/i;
export const PINTEREST_TAG_RE = /^\d{10,16}$/;

/** Where a snippet goes and what consent it needs before it may run. */
export const snippetSchema = z.object({
  id: z.string().regex(/^[\w-]{4,40}$/),
  name: z.string().trim().min(1, 'Укажите название кода').max(80),
  /** Free label (Pinterest, ChatGPT Ads, Yandex Metrica …) for the list and diagnostics. */
  platform: z.string().trim().max(40).optional().default(''),
  placement: z.enum(['head', 'body']),
  /** necessary = runs for everyone (only for non-tracking scripts!), otherwise after that consent. */
  category: z.enum(['necessary', 'analytics', 'advertising']),
  code: z.string().max(20_000, 'Код слишком длинный (до 20 000 символов)'),
  enabled: z.boolean(),
});
export type TrackingSnippet = z.infer<typeof snippetSchema>;

const HOST_RE = /^(https:\/\/)?(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/i;
const PARAM_RE = /^[a-z][a-z0-9_]{1,30}$/i;

export const trackingSettingsSchema = z.object({
  gtmId: opt(ID_PATTERNS.NEXT_PUBLIC_GTM_ID, 'GTM: формат GTM-XXXXXXX'),
  ga4Id: opt(ID_PATTERNS.NEXT_PUBLIC_GA4_MEASUREMENT_ID, 'GA4: формат G-XXXXXXXXXX'),
  googleAdsId: opt(ID_PATTERNS.NEXT_PUBLIC_GOOGLE_ADS_ID, 'Google Ads: формат AW-123456789'),
  googleAdsLabels: z
    .object({
      LEAD: opt(LABEL_RE, 'Метка конверсии Google Ads: 4–40 символов'),
      BOOKING: opt(LABEL_RE, 'Метка конверсии Google Ads: 4–40 символов'),
      BEGIN: opt(LABEL_RE, 'Метка конверсии Google Ads: 4–40 символов'),
      CONTACT: opt(LABEL_RE, 'Метка конверсии Google Ads: 4–40 символов'),
      PURCHASE: opt(LABEL_RE, 'Метка конверсии Google Ads: 4–40 символов'),
    })
    .prefault({}),
  googleAdsEnhanced: z.boolean().default(false),
  metaPixelId: opt(ID_PATTERNS.NEXT_PUBLIC_META_PIXEL_ID, 'Meta Pixel: только цифры'),
  tiktokPixelId: opt(ID_PATTERNS.NEXT_PUBLIC_TIKTOK_PIXEL_ID, 'TikTok Pixel: заглавные буквы и цифры'),
  redditPixelId: opt(ID_PATTERNS.NEXT_PUBLIC_REDDIT_PIXEL_ID, 'Reddit Pixel: формат a2_…'),
  pinterestTagId: opt(PINTEREST_TAG_RE, 'Pinterest Tag: 10–16 цифр'),
  xPixelId: opt(ID_PATTERNS.NEXT_PUBLIC_X_PIXEL_ID, 'X Pixel: 4–10 латинских букв и цифр'),
  xEvents: z
    .object({
      VIEW_CONTENT: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
      CTA: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
      CONTACT: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
      LEAD: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
      BEGIN_BOOKING: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
      BOOKING: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
      PURCHASE: opt(X_EVENT_RE, 'Событие X: формат tw-xxxxx-yyyyy'),
    })
    .prefault({}),
  consentMode: z.enum(['basic', 'advanced']).optional(),
  sendHashedUserData: z.boolean().default(false),
  snippets: z.array(snippetSchema).max(30, 'Не больше 30 кодов').default([]),
  /** Extra domains for the Content-Security-Policy (scripts of custom snippets, their requests and images). */
  cspHosts: z
    .array(z.string().trim().toLowerCase().refine((h) => HOST_RE.test(h), { message: 'Домен: например connect.example.com или *.example.com' }))
    .max(40, 'Не больше 40 доменов')
    .default([]),
  /** Extra URL parameters kept as click ids (e.g. utm_id, oppref for ChatGPT Ads). */
  customClickIdParams: z
    .array(z.string().trim().refine((p) => PARAM_RE.test(p), { message: 'Параметр: латиница, цифры и _' }))
    .max(10)
    .default([]),
});
export type TrackingSettings = z.infer<typeof trackingSettingsSchema>;

export const EMPTY_TRACKING: TrackingSettings = trackingSettingsSchema.parse({});

/** Click ids that are always captured in addition to the built-in list (ChatGPT Ads, generic utm_id). */
export const DEFAULT_EXTRA_CLICK_PARAMS = ['oppref', 'utm_id'];

/** Secrets (write-only in the CRM). Plain values only exist in memory on the server. */
export const SECRET_FIELDS = [
  'GA4_API_SECRET',
  'META_CAPI_ACCESS_TOKEN',
  'META_TEST_EVENT_CODE',
  'TIKTOK_EVENTS_API_ACCESS_TOKEN',
  'TIKTOK_TEST_EVENT_CODE',
  'REDDIT_CONVERSIONS_ACCESS_TOKEN',
  'REDDIT_TEST_ID',
  'PINTEREST_CONVERSIONS_ACCESS_TOKEN',
  'PINTEREST_AD_ACCOUNT_ID',
  'X_ADS_CONSUMER_KEY',
  'X_ADS_CONSUMER_SECRET',
  'X_ADS_ACCESS_TOKEN',
  'X_ADS_ACCESS_TOKEN_SECRET',
] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

type Env = Record<string, string | undefined>;

/** Environment overlaid with the CRM values (CRM first). */
export function effectiveEnv(env: Env, settings: TrackingSettings, secrets: Partial<Record<SecretField, string>> = {}): Env {
  const out: Env = { ...env };
  const put = (key: string, v: string | undefined) => {
    if (v) out[key] = v;
  };
  put('NEXT_PUBLIC_GTM_ID', settings.gtmId);
  put('NEXT_PUBLIC_GA4_MEASUREMENT_ID', settings.ga4Id);
  put('NEXT_PUBLIC_GOOGLE_ADS_ID', settings.googleAdsId);
  for (const k of ['LEAD', 'BOOKING', 'BEGIN', 'CONTACT', 'PURCHASE'] as GoogleAdsKey[]) put(`NEXT_PUBLIC_GOOGLE_ADS_LABEL_${k}`, settings.googleAdsLabels[k]);
  if (settings.googleAdsEnhanced) out.NEXT_PUBLIC_GOOGLE_ADS_ENHANCED_CONVERSIONS = 'true';
  put('NEXT_PUBLIC_META_PIXEL_ID', settings.metaPixelId);
  put('NEXT_PUBLIC_TIKTOK_PIXEL_ID', settings.tiktokPixelId);
  put('NEXT_PUBLIC_REDDIT_PIXEL_ID', settings.redditPixelId);
  put('NEXT_PUBLIC_PINTEREST_TAG_ID', settings.pinterestTagId);
  put('NEXT_PUBLIC_X_PIXEL_ID', settings.xPixelId);
  for (const k of ['VIEW_CONTENT', 'CTA', 'CONTACT', 'LEAD', 'BEGIN_BOOKING', 'BOOKING', 'PURCHASE'] as XEventKey[]) put(`NEXT_PUBLIC_X_EVENT_${k}`, settings.xEvents[k]);
  if (settings.consentMode) out.NEXT_PUBLIC_CONSENT_MODE = settings.consentMode;
  if (settings.sendHashedUserData) out.ADS_SEND_HASHED_USER_DATA = 'true';
  for (const [k, v] of Object.entries(secrets)) put(k, v);
  return out;
}

export function mergedPublicConfig(env: Env, settings: TrackingSettings): PublicAnalyticsConfig {
  return publicAnalyticsConfig(effectiveEnv(env, settings));
}

export function mergedServerConfig(env: Env, settings: TrackingSettings, secrets: Partial<Record<SecretField, string>>): ServerAnalyticsConfig {
  return serverAnalyticsConfig(effectiveEnv(env, settings, secrets));
}

/** Snippets that may run on the public site, without their disabled entries. */
export function activeSnippets(list: TrackingSnippet[]): TrackingSnippet[] {
  return list.filter((s) => s.enabled && s.code.trim());
}

/** Domains referenced by snippets (src / href / https://… in the code) — shown in the CRM to add them to the CSP. */
export function snippetHosts(code: string): string[] {
  const hosts = new Set<string>();
  for (const m of code.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase());
  for (const m of code.matchAll(/(?:src|href)\s*=\s*["']\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase());
  return [...hosts];
}
