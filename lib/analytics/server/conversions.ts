// Server-side conversion requests (Conversions APIs). Pure builders: they turn
// one conversion into an HTTP request; the outbox transport sends it. Nothing
// here reads the database or the network, so every platform format is unit-tested.
//
// De-duplication with the browser pixels: the browser event and the server
// request carry the same id (Meta event_id, TikTok event_id, Reddit
// conversion_id, X conversion_id). Confirmed bookings are server-only.

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { META_EVENTS, PINTEREST_EVENTS, REDDIT_EVENTS, TIKTOK_EVENTS, X_EVENTS, redditApiType, type ServerEventName } from '../events';
import type { ServerAnalyticsConfig, ServerPlatform } from '../config';

export interface ServerConversion {
  event: ServerEventName;
  /** Same id as the browser event (lead / booking request) or a stable server id (confirmed booking). */
  eventId: string;
  eventTime: Date;
  /** Page the conversion happened on (absolute URL, no query string). */
  sourceUrl: string;
  value?: number;
  currency: 'KZT';
  /** Public request number (SS-00012 / T-00003). */
  orderId: string;
  contentId?: string;
  contentName?: string;
  clickIds: Partial<Record<string, string>>;
  browserIds: { gaClientId?: string; fbp?: string; fbc?: string; ttp?: string; epik?: string; userAgent?: string };
  /** SHA-256 of normalised email / phone (only when ADS_SEND_HASHED_USER_DATA=true). */
  hashedEmail?: string;
  hashedPhone?: string;
  /** Visitor allowed analytics / advertising when the request was sent. */
  consentAnalytics: boolean;
  consentAds: boolean;
}

export interface HttpRequest {
  platform: ServerPlatform;
  method: 'POST';
  url: string;
  headers: Record<string, string>;
  body: string;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
export function hashEmail(email: string | null | undefined): string | undefined {
  const v = email?.trim().toLowerCase();
  return v ? sha256Hex(v) : undefined;
}
/** E.164 phone ("+77001234567") → SHA-256. Meta / TikTok want digits only; X wants E.164. */
export function hashPhone(e164: string | null | undefined, format: 'digits' | 'e164' = 'digits'): string | undefined {
  if (!e164) return undefined;
  return sha256Hex(format === 'digits' ? e164.replace(/\D/g, '') : e164);
}

/** Why a conversion is not sent to a platform (null = send). */
export function skipReason(platform: ServerPlatform, c: ServerConversion, config: ServerAnalyticsConfig): string | null {
  if (!config[platform]) return 'not_configured';
  if (platform === 'ga4') {
    if (c.event !== 'booking_confirmed') return 'browser_sends_this_event';
    if (!c.consentAnalytics) return 'no_analytics_consent';
    if (!c.browserIds.gaClientId) return 'no_ga_client_id';
    return null;
  }
  if (!c.consentAds) return 'no_advertising_consent';
  if (platform === 'meta' && !META_EVENTS[c.event]) return 'no_mapping';
  if (platform === 'meta' && !c.browserIds.userAgent) return 'no_user_agent';
  if (platform === 'tiktok' && !TIKTOK_EVENTS[c.event]) return 'no_mapping';
  if (platform === 'reddit') {
    if (!REDDIT_EVENTS[c.event]) return 'no_mapping';
    if (!c.clickIds.rdt_cid && !c.hashedEmail && !c.hashedPhone) return 'no_identifier';
  }
  if (platform === 'pinterest') {
    if (!PINTEREST_EVENTS[c.event]) return 'no_mapping';
    if (!c.clickIds.epik && !c.browserIds.epik && !c.hashedEmail && !c.hashedPhone) return 'no_identifier';
  }
  if (platform === 'x') {
    const key = X_EVENTS[c.event];
    if (!key || !config.x?.events[key]) return 'no_event_id';
    if (!c.clickIds.twclid && !c.hashedEmail && !c.hashedPhone) return 'no_identifier';
  }
  return null;
}

const unix = (d: Date) => Math.floor(d.getTime() / 1000);

// ─── Meta Conversions API ────────────────────────────────────────────────────

export function metaRequest(c: ServerConversion, cfg: NonNullable<ServerAnalyticsConfig['meta']>): HttpRequest {
  const m = META_EVENTS[c.event]!;
  const user_data: Record<string, unknown> = { client_user_agent: c.browserIds.userAgent };
  if (c.browserIds.fbp) user_data.fbp = c.browserIds.fbp;
  if (c.browserIds.fbc) user_data.fbc = c.browserIds.fbc;
  if (c.hashedEmail) user_data.em = [c.hashedEmail];
  if (c.hashedPhone) user_data.ph = [c.hashedPhone];
  const event = {
    event_name: m.event,
    event_time: unix(c.eventTime),
    event_id: c.eventId,
    action_source: 'website',
    event_source_url: c.sourceUrl,
    user_data,
    custom_data: {
      currency: c.currency,
      ...(c.value !== undefined ? { value: c.value } : {}),
      order_id: c.orderId,
      ...(c.contentId ? { content_ids: [c.contentId], content_type: 'product', content_name: c.contentName } : {}),
    },
  };
  return {
    platform: 'meta',
    method: 'POST',
    url: `https://graph.facebook.com/${cfg.apiVersion}/${cfg.pixelId}/events`,
    headers: { 'Content-Type': 'application/json' },
    // Token in the body, not the URL, so it never appears in logs of URLs.
    body: JSON.stringify({ data: [event], access_token: cfg.accessToken, ...(cfg.testEventCode ? { test_event_code: cfg.testEventCode } : {}) }),
  };
}

// ─── TikTok Events API 2.0 ───────────────────────────────────────────────────

export function tiktokRequest(c: ServerConversion, cfg: NonNullable<ServerAnalyticsConfig['tiktok']>): HttpRequest {
  const user: Record<string, unknown> = {};
  if (c.clickIds.ttclid) user.ttclid = c.clickIds.ttclid;
  if (c.browserIds.ttp) user.ttp = c.browserIds.ttp;
  if (c.browserIds.userAgent) user.user_agent = c.browserIds.userAgent;
  if (c.hashedEmail) user.email = c.hashedEmail;
  if (c.hashedPhone) user.phone = c.hashedPhone;
  return {
    platform: 'tiktok',
    method: 'POST',
    url: 'https://business-api.tiktok.com/open_api/v1.3/event/track/',
    headers: { 'Content-Type': 'application/json', 'Access-Token': cfg.accessToken },
    body: JSON.stringify({
      event_source: 'web',
      event_source_id: cfg.pixelId,
      ...(cfg.testEventCode ? { test_event_code: cfg.testEventCode } : {}),
      data: [
        {
          event: TIKTOK_EVENTS[c.event],
          event_time: unix(c.eventTime),
          event_id: c.eventId,
          user,
          page: { url: c.sourceUrl },
          properties: {
            currency: c.currency,
            ...(c.value !== undefined ? { value: c.value } : {}),
            order_id: c.orderId,
            ...(c.contentId ? { content_type: 'product', contents: [{ content_id: c.contentId, content_name: c.contentName }] } : {}),
          },
        },
      ],
    }),
  };
}

// ─── Reddit Conversions API v3 ───────────────────────────────────────────────

export function redditRequest(c: ServerConversion, cfg: NonNullable<ServerAnalyticsConfig['reddit']>): HttpRequest {
  const m = REDDIT_EVENTS[c.event]!;
  const user: Record<string, unknown> = {};
  if (c.hashedEmail) user.email = c.hashedEmail;
  if (c.hashedPhone) user.phone_number = c.hashedPhone;
  if (c.browserIds.userAgent) user.user_agent = c.browserIds.userAgent;
  return {
    platform: 'reddit',
    method: 'POST',
    url: `https://ads-api.reddit.com/api/v3/pixels/${encodeURIComponent(cfg.pixelId)}/conversion_events`,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.accessToken}`, 'User-Agent': 'shymkent-studio-conversions/1.0' },
    body: JSON.stringify({
      data: {
        ...(cfg.testId ? { test_id: cfg.testId } : {}),
        events: [
          {
            // v3: Unix time in milliseconds.
            event_at: c.eventTime.getTime(),
            action_source: 'WEBSITE',
            type: { tracking_type: redditApiType(m), ...(m.customEventName ? { custom_event_name: m.customEventName } : {}) },
            ...(c.clickIds.rdt_cid ? { click_id: c.clickIds.rdt_cid } : {}),
            metadata: {
              conversion_id: c.eventId,
              currency: c.currency,
              ...(c.value !== undefined ? { value: c.value } : {}),
              ...(c.contentId ? { products: [{ id: c.contentId, name: c.contentName }] } : {}),
            },
            user,
          },
        ],
      },
    }),
  };
}

// ─── Pinterest Conversions API (v5) ──────────────────────────────────────────

export function pinterestRequest(c: ServerConversion, cfg: NonNullable<ServerAnalyticsConfig['pinterest']>, test = false): HttpRequest {
  const user_data: Record<string, unknown> = {};
  if (c.browserIds.userAgent) user_data.client_user_agent = c.browserIds.userAgent;
  const clickId = c.clickIds.epik ?? c.browserIds.epik;
  if (clickId) user_data.click_id = clickId;
  if (c.hashedEmail) user_data.em = [c.hashedEmail];
  if (c.hashedPhone) user_data.ph = [c.hashedPhone];
  return {
    platform: 'pinterest',
    method: 'POST',
    url: `https://api.pinterest.com/v5/ad_accounts/${encodeURIComponent(cfg.adAccountId)}/events${test ? '?test=true' : ''}`,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.accessToken}` },
    body: JSON.stringify({
      data: [
        {
          event_name: PINTEREST_EVENTS[c.event],
          action_source: 'web',
          event_time: unix(c.eventTime),
          event_id: c.eventId,
          event_source_url: c.sourceUrl,
          user_data,
          custom_data: {
            currency: c.currency,
            ...(c.value !== undefined ? { value: String(c.value) } : {}),
            order_id: c.orderId,
            ...(c.contentId ? { content_ids: [c.contentId], contents: [{ id: c.contentId, item_name: c.contentName, quantity: 1 }] } : {}),
          },
        },
      ],
    }),
  };
}

// ─── X Conversion API (OAuth 1.0a user context) ──────────────────────────────

const pct = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

/** OAuth 1.0a HMAC-SHA1 Authorization header (RFC 5849). With a JSON body no body parameters are signed. */
export function oauth1Header(
  method: string,
  url: string,
  creds: { consumerKey: string; consumerSecret: string; accessToken: string; accessTokenSecret: string },
  nonce = randomBytes(16).toString('hex'),
  timestamp = Math.floor(Date.now() / 1000),
  /** Form-encoded body parameters (signed); JSON bodies have none. */
  bodyParams: Record<string, string> = {},
): string {
  const params: Record<string, string> = {
    oauth_consumer_key: creds.consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(timestamp),
    oauth_token: creds.accessToken,
    oauth_version: '1.0',
  };
  const u = new URL(url);
  const all: [string, string][] = [...Object.entries(params), ...[...u.searchParams.entries()], ...Object.entries(bodyParams)];
  const normalized = all
    .map(([k, v]) => [pct(k), pct(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const base = [method.toUpperCase(), pct(`${u.origin}${u.pathname}`), pct(normalized)].join('&');
  const signature = createHmac('sha1', `${pct(creds.consumerSecret)}&${pct(creds.accessTokenSecret)}`).update(base).digest('base64');
  return `OAuth ${Object.entries({ ...params, oauth_signature: signature })
    .map(([k, v]) => `${pct(k)}="${pct(v)}"`)
    .join(', ')}`;
}

export function xRequest(c: ServerConversion, cfg: NonNullable<ServerAnalyticsConfig['x']>, signing?: { nonce: string; timestamp: number }): HttpRequest {
  const eventId = cfg.events[X_EVENTS[c.event]!]!;
  const identifiers: Record<string, string>[] = [];
  if (c.clickIds.twclid) identifiers.push({ twclid: c.clickIds.twclid });
  if (c.hashedEmail) identifiers.push({ hashed_email: c.hashedEmail });
  if (c.hashedPhone) identifiers.push({ hashed_phone_number: c.hashedPhone });
  const url = `https://ads-api.x.com/${cfg.apiVersion}/measurement/conversions/${encodeURIComponent(cfg.pixelId)}`;
  return {
    platform: 'x',
    method: 'POST',
    url,
    headers: { 'Content-Type': 'application/json', Authorization: oauth1Header('POST', url, cfg, signing?.nonce, signing?.timestamp) },
    body: JSON.stringify({
      conversions: [
        {
          conversion_time: c.eventTime.toISOString(),
          event_id: eventId,
          identifiers,
          conversion_id: c.eventId,
          ...(c.value !== undefined ? { value: c.value.toFixed(2), price_currency: c.currency } : {}),
          number_items: 1,
          ...(c.contentId ? { contents: [{ content_id: c.contentId, content_name: c.contentName, num_items: 1 }] } : {}),
        },
      ],
    }),
  };
}

// ─── GA4 Measurement Protocol (confirmed bookings only) ──────────────────────

export function ga4Request(c: ServerConversion, cfg: NonNullable<ServerAnalyticsConfig['ga4']>, debug = false): HttpRequest {
  const q = new URLSearchParams({ measurement_id: cfg.measurementId, api_secret: cfg.apiSecret });
  return {
    platform: 'ga4',
    method: 'POST',
    url: `https://www.google-analytics.com/${debug ? 'debug/' : ''}mp/collect?${q}`,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: c.browserIds.gaClientId,
      timestamp_micros: c.eventTime.getTime() * 1000,
      consent: { ad_user_data: c.consentAds ? 'GRANTED' : 'DENIED', ad_personalization: c.consentAds ? 'GRANTED' : 'DENIED' },
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: c.orderId,
            currency: c.currency,
            value: c.value ?? 0,
            ...(c.contentId ? { items: [{ item_id: c.contentId, item_name: c.contentName, price: c.value ?? 0, quantity: 1 }] } : {}),
            engagement_time_msec: 1,
          },
        },
      ],
    }),
  };
}

export function buildConversionRequest(platform: ServerPlatform, c: ServerConversion, config: ServerAnalyticsConfig): HttpRequest {
  switch (platform) {
    case 'meta':
      return metaRequest(c, config.meta!);
    case 'tiktok':
      return tiktokRequest(c, config.tiktok!);
    case 'reddit':
      return redditRequest(c, config.reddit!);
    case 'pinterest':
      return pinterestRequest(c, config.pinterest!);
    case 'x':
      return xRequest(c, config.x!);
    case 'ga4':
      return ga4Request(c, config.ga4!);
  }
}

/** Removes tokens from text before it is logged or stored (outbox lastError). */
export function redactSecrets(text: string, config: ServerAnalyticsConfig): string {
  const secrets = [
    config.meta?.accessToken,
    config.tiktok?.accessToken,
    config.reddit?.accessToken,
    config.pinterest?.accessToken,
    config.x?.consumerSecret,
    config.x?.accessToken,
    config.x?.accessTokenSecret,
    config.ga4?.apiSecret,
  ].filter((s): s is string => Boolean(s && s.length > 3));
  let out = text;
  for (const s of secrets) out = out.split(s).join('[redacted]');
  return out.replace(/(access_token|api_secret)=[^&\s"]+/g, '$1=[redacted]');
}
