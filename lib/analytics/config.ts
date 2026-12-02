// Which analytics / advertising integrations are configured. Pure: reads the
// environment passed in. Public ids (NEXT_PUBLIC_*) go to the browser; server
// tokens never do (see serverAnalyticsConfig).

import type { GoogleAdsKey, PlatformId, XEventKey } from './events';

export interface PublicAnalyticsConfig {
  gtmId: string | null;
  ga4Id: string | null;
  googleAds: { id: string; labels: Partial<Record<GoogleAdsKey, string>>; enhancedConversions: boolean } | null;
  metaPixelId: string | null;
  tiktokPixelId: string | null;
  redditPixelId: string | null;
  pinterestTagId: string | null;
  x: { pixelId: string; events: Partial<Record<XEventKey, string>> } | null;
  /** 'basic' (default): Google tags load only after consent. 'advanced': they load with consent denied and send cookieless pings. */
  consentMode: 'basic' | 'advanced';
  /** First-party analytics for the CRM dashboard (on unless disabled). */
  firstParty: boolean;
  /** Extra URL parameters kept as click ids (CRM setting + built-in oppref / utm_id). */
  extraClickParams: string[];
}

type Env = Record<string, string | undefined>;

const val = (env: Env, key: string, re: RegExp): string | null => {
  const v = env[key]?.trim();
  return v && re.test(v) ? v : null;
};

export const ID_PATTERNS = {
  NEXT_PUBLIC_GTM_ID: /^GTM-[A-Z0-9]{4,12}$/,
  NEXT_PUBLIC_GA4_MEASUREMENT_ID: /^G-[A-Z0-9]{4,16}$/,
  NEXT_PUBLIC_GOOGLE_ADS_ID: /^AW-\d{6,15}$/,
  NEXT_PUBLIC_META_PIXEL_ID: /^\d{8,20}$/,
  NEXT_PUBLIC_TIKTOK_PIXEL_ID: /^[A-Z0-9]{10,30}$/,
  NEXT_PUBLIC_REDDIT_PIXEL_ID: /^(a2_|t2_)[a-z0-9]{4,20}$/i,
  NEXT_PUBLIC_X_PIXEL_ID: /^[a-z0-9]{4,10}$/i,
  NEXT_PUBLIC_PINTEREST_TAG_ID: /^\d{10,16}$/,
} as const;

const LABEL_RE = /^[\w-]{4,40}$/;
const X_EVENT_RE = /^tw-[a-z0-9]{4,10}-[a-z0-9]{4,10}$/i;
const GOOGLE_ADS_KEYS: GoogleAdsKey[] = ['LEAD', 'BOOKING', 'BEGIN', 'CONTACT', 'PURCHASE'];
const X_KEYS: XEventKey[] = ['VIEW_CONTENT', 'CTA', 'CONTACT', 'LEAD', 'BEGIN_BOOKING', 'BOOKING', 'PURCHASE'];

/**
 * Providers switched off without deleting their ids, e.g.
 * NEXT_PUBLIC_ANALYTICS_DISABLED_PROVIDERS="meta,tiktok" (browser tag and its Conversions API both stop).
 * Ids: gtm, ga4, google_ads, meta, tiktok, reddit, pinterest, x.
 */
export function disabledProviders(env: Env): Set<PlatformId> {
  const all: PlatformId[] = ['gtm', 'ga4', 'google_ads', 'meta', 'tiktok', 'reddit', 'pinterest', 'x'];
  const listed = (env.NEXT_PUBLIC_ANALYTICS_DISABLED_PROVIDERS ?? '').split(',').map((s) => s.trim().toLowerCase());
  return new Set(all.filter((p) => listed.includes(p)));
}

export function publicAnalyticsConfig(env: Env = process.env): PublicAnalyticsConfig {
  const off = disabledProviders(env);
  const on = <T>(p: PlatformId, v: T | null): T | null => (off.has(p) ? null : v);
  const adsId = on('google_ads', val(env, 'NEXT_PUBLIC_GOOGLE_ADS_ID', ID_PATTERNS.NEXT_PUBLIC_GOOGLE_ADS_ID));
  const labels: Partial<Record<GoogleAdsKey, string>> = {};
  for (const k of GOOGLE_ADS_KEYS) {
    const v = val(env, `NEXT_PUBLIC_GOOGLE_ADS_LABEL_${k}`, LABEL_RE);
    if (v) labels[k] = v;
  }
  const xPixel = on('x', val(env, 'NEXT_PUBLIC_X_PIXEL_ID', ID_PATTERNS.NEXT_PUBLIC_X_PIXEL_ID));
  const xEvents: Partial<Record<XEventKey, string>> = {};
  for (const k of X_KEYS) {
    const v = val(env, `NEXT_PUBLIC_X_EVENT_${k}`, X_EVENT_RE);
    if (v) xEvents[k] = v;
  }
  return {
    gtmId: on('gtm', val(env, 'NEXT_PUBLIC_GTM_ID', ID_PATTERNS.NEXT_PUBLIC_GTM_ID)),
    ga4Id: on('ga4', val(env, 'NEXT_PUBLIC_GA4_MEASUREMENT_ID', ID_PATTERNS.NEXT_PUBLIC_GA4_MEASUREMENT_ID)),
    googleAds: adsId ? { id: adsId, labels, enhancedConversions: env.NEXT_PUBLIC_GOOGLE_ADS_ENHANCED_CONVERSIONS === 'true' } : null,
    metaPixelId: on('meta', val(env, 'NEXT_PUBLIC_META_PIXEL_ID', ID_PATTERNS.NEXT_PUBLIC_META_PIXEL_ID)),
    tiktokPixelId: on('tiktok', val(env, 'NEXT_PUBLIC_TIKTOK_PIXEL_ID', ID_PATTERNS.NEXT_PUBLIC_TIKTOK_PIXEL_ID)),
    redditPixelId: on('reddit', val(env, 'NEXT_PUBLIC_REDDIT_PIXEL_ID', ID_PATTERNS.NEXT_PUBLIC_REDDIT_PIXEL_ID)),
    pinterestTagId: on('pinterest', val(env, 'NEXT_PUBLIC_PINTEREST_TAG_ID', ID_PATTERNS.NEXT_PUBLIC_PINTEREST_TAG_ID)),
    x: xPixel ? { pixelId: xPixel, events: xEvents } : null,
    consentMode: env.NEXT_PUBLIC_CONSENT_MODE === 'advanced' ? 'advanced' : 'basic',
    firstParty: env.NEXT_PUBLIC_FIRST_PARTY_ANALYTICS !== 'false',
    extraClickParams: ['oppref', 'utm_id', ...(env.EXTRA_CLICK_ID_PARAMS ?? '').split(',').map((s) => s.trim()).filter((s) => /^[a-z][a-z0-9_]{1,30}$/i.test(s))].filter(
      (v, i, a) => a.indexOf(v) === i,
    ),
  };
}

export function enabledBrowserPlatforms(c: PublicAnalyticsConfig): PlatformId[] {
  const list: PlatformId[] = [];
  if (c.gtmId) list.push('gtm');
  if (c.ga4Id) list.push('ga4');
  if (c.googleAds) list.push('google_ads');
  if (c.metaPixelId) list.push('meta');
  if (c.tiktokPixelId) list.push('tiktok');
  if (c.redditPixelId) list.push('reddit');
  if (c.pinterestTagId) list.push('pinterest');
  if (c.x) list.push('x');
  return list;
}

/** CSP host groups to allow (security-headers.js). */
export function cspGroups(c: PublicAnalyticsConfig): { google: boolean; meta: boolean; tiktok: boolean; reddit: boolean; pinterest: boolean; x: boolean } {
  return {
    google: Boolean(c.gtmId || c.ga4Id || c.googleAds),
    meta: Boolean(c.metaPixelId),
    tiktok: Boolean(c.tiktokPixelId),
    reddit: Boolean(c.redditPixelId),
    pinterest: Boolean(c.pinterestTagId),
    x: Boolean(c.x),
  };
}

// ─── Server-side (Conversions APIs) ──────────────────────────────────────────

export type ServerPlatform = 'meta' | 'tiktok' | 'reddit' | 'pinterest' | 'x' | 'ga4';
export const SERVER_PLATFORMS: ServerPlatform[] = ['meta', 'tiktok', 'reddit', 'pinterest', 'x', 'ga4'];

export interface ServerAnalyticsConfig {
  meta: { pixelId: string; accessToken: string; testEventCode: string | null; apiVersion: string } | null;
  tiktok: { pixelId: string; accessToken: string; testEventCode: string | null } | null;
  reddit: { pixelId: string; accessToken: string; testId: string | null } | null;
  pinterest: { adAccountId: string; accessToken: string } | null;
  x: {
    pixelId: string;
    consumerKey: string;
    consumerSecret: string;
    accessToken: string;
    accessTokenSecret: string;
    events: Partial<Record<XEventKey, string>>;
    apiVersion: string;
  } | null;
  ga4: { measurementId: string; apiSecret: string } | null;
  /** Send SHA-256 hashes of the client's email / phone with server conversions (off unless enabled). */
  sendHashedUserData: boolean;
}

const filled = (env: Env, key: string) => env[key]?.trim() || null;

export function serverAnalyticsConfig(env: Env = process.env): ServerAnalyticsConfig {
  const pub = publicAnalyticsConfig(env);
  const metaToken = filled(env, 'META_CAPI_ACCESS_TOKEN');
  const ttToken = filled(env, 'TIKTOK_EVENTS_API_ACCESS_TOKEN');
  const rdToken = filled(env, 'REDDIT_CONVERSIONS_ACCESS_TOKEN');
  const pinToken = filled(env, 'PINTEREST_CONVERSIONS_ACCESS_TOKEN');
  const pinAccount = filled(env, 'PINTEREST_AD_ACCOUNT_ID');
  const ga4Secret = filled(env, 'GA4_API_SECRET');
  const xKeys = ['X_ADS_CONSUMER_KEY', 'X_ADS_CONSUMER_SECRET', 'X_ADS_ACCESS_TOKEN', 'X_ADS_ACCESS_TOKEN_SECRET'].map((k) => filled(env, k));
  return {
    meta:
      pub.metaPixelId && metaToken
        ? { pixelId: pub.metaPixelId, accessToken: metaToken, testEventCode: filled(env, 'META_TEST_EVENT_CODE'), apiVersion: filled(env, 'META_GRAPH_API_VERSION') ?? 'v26.0' }
        : null,
    tiktok: pub.tiktokPixelId && ttToken ? { pixelId: pub.tiktokPixelId, accessToken: ttToken, testEventCode: filled(env, 'TIKTOK_TEST_EVENT_CODE') } : null,
    reddit: pub.redditPixelId && rdToken ? { pixelId: pub.redditPixelId, accessToken: rdToken, testId: filled(env, 'REDDIT_TEST_ID') } : null,
    pinterest: !disabledProviders(env).has('pinterest') && pinToken && pinAccount && /^\d{6,20}$/.test(pinAccount) ? { adAccountId: pinAccount, accessToken: pinToken } : null,
    x:
      pub.x && xKeys.every(Boolean)
        ? {
            pixelId: pub.x.pixelId,
            consumerKey: xKeys[0]!,
            consumerSecret: xKeys[1]!,
            accessToken: xKeys[2]!,
            accessTokenSecret: xKeys[3]!,
            events: pub.x.events,
            apiVersion: filled(env, 'X_ADS_API_VERSION') ?? '12',
          }
        : null,
    ga4: pub.ga4Id && ga4Secret ? { measurementId: pub.ga4Id, apiSecret: ga4Secret } : null,
    sendHashedUserData: env.ADS_SEND_HASHED_USER_DATA === 'true',
  };
}

export function enabledServerPlatforms(c: ServerAnalyticsConfig): ServerPlatform[] {
  return SERVER_PLATFORMS.filter((p) => c[p] !== null);
}
