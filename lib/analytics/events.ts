// The one catalogue of analytics events. Pure module (browser, server, tests).
//
// Components never call an advertising SDK: they call `track()` from
// lib/analytics/client.ts with an internal event name from this list. Each
// platform adapter translates the internal event into its own standard event
// with the tables below, so adding a platform never touches the site.
//
// Privacy: only the parameters listed in PARAM_RULES survive `sanitizeParams`;
// anything that looks like an email address or a phone number is dropped.

export const EVENT_NAMES = [
  'page_view',
  'view_section',
  'view_service',
  'view_package',
  'select_service',
  'select_package',
  'click_cta',
  'click_book_now',
  'form_start',
  'form_submit',
  'generate_lead',
  'begin_booking',
  'select_booking_date',
  'select_booking_time',
  'booking_step_completed',
  'booking_abandoned',
  'booking_completed',
  'click_phone',
  'click_email',
  'click_instagram',
  'click_whatsapp',
  'click_map',
  'view_gallery',
  'play_video',
  'scroll_depth',
  'click_telegram',
  // First-party only (CRM dashboard), never sent to ad platforms or GA4:
  'cta_impression',
  'page_engagement',
] as const;
export type AnalyticsEventName = (typeof EVENT_NAMES)[number];

/** Sent only by the server (outbox), when the studio confirms a booking in the CRM. */
/** Measured for the CRM dashboard only (button CTR, reading time); not forwarded to any vendor. */
export const INTERNAL_EVENTS: ReadonlySet<string> = new Set(['cta_impression', 'page_engagement']);

export const SERVER_EVENT_NAMES = ['generate_lead', 'booking_completed', 'booking_confirmed'] as const;
export type ServerEventName = (typeof SERVER_EVENT_NAMES)[number];

export function isEventName(value: unknown): value is AnalyticsEventName {
  return typeof value === 'string' && (EVENT_NAMES as readonly string[]).includes(value);
}

export interface EventParams {
  page_path?: string;
  page_title?: string;
  page_location_type?: string;
  section_name?: string;
  /** Room (studio space) slug, e.g. "small". */
  service_id?: string;
  service_name?: string;
  /** Tariff slug, e.g. "pro". */
  package_id?: string;
  package_name?: string;
  booking_step?: number;
  booking_step_name?: string;
  /** Public request number only ("SS-00012", "T-00003"). */
  booking_id?: string;
  booking_date?: string;
  booking_time?: string;
  duration_minutes?: number;
  participants?: number;
  /** Stable id of a button (data-analytics-id or derived from its place and text) — CTR per button. */
  button_id?: string;
  button_name?: string;
  button_location?: string;
  link_domain?: string;
  form_name?: string;
  gallery_name?: string;
  video_id?: string;
  video_title?: string;
  percent_scrolled?: number;
  /** Seconds the page was visible (page_engagement). */
  engaged_seconds?: number;
  landing_slug?: string;
  value?: number;
  currency?: 'KZT';
  traffic_source?: string;
  campaign?: string;
  locale?: string;
}
export type EventParamKey = keyof EventParams;

type Rule = 'text' | 'slug' | 'int' | 'money' | 'path';

const PARAM_RULES: Record<EventParamKey, Rule> = {
  page_path: 'path',
  page_title: 'text',
  page_location_type: 'slug',
  section_name: 'slug',
  service_id: 'slug',
  service_name: 'text',
  package_id: 'slug',
  package_name: 'text',
  booking_step: 'int',
  booking_step_name: 'slug',
  booking_id: 'slug',
  booking_date: 'slug',
  booking_time: 'slug',
  duration_minutes: 'int',
  participants: 'int',
  button_id: 'slug',
  button_name: 'text',
  button_location: 'slug',
  link_domain: 'slug',
  form_name: 'slug',
  gallery_name: 'text',
  video_id: 'slug',
  video_title: 'text',
  percent_scrolled: 'int',
  engaged_seconds: 'int',
  landing_slug: 'slug',
  value: 'money',
  currency: 'slug',
  traffic_source: 'slug',
  campaign: 'text',
  locale: 'slug',
};

export const PARAM_KEYS = Object.keys(PARAM_RULES) as EventParamKey[];

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// Seven or more digits in a row (optionally separated by spaces, dashes, brackets) = probably a phone number.
const PHONE_RE = /(?:\+?\d[\s\-().]*){7,}/;

/** True when a string looks like personal data that must never reach analytics. */
export function looksPersonal(value: string): boolean {
  return EMAIL_RE.test(value) || PHONE_RE.test(value);
}

const BOOKING_ID_RE = /^(SS|T)-\d{1,10}$/;

function cleanValue(key: EventParamKey, rule: Rule, raw: unknown): string | number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (rule === 'int' || rule === 'money') {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 100_000_000) return undefined;
    return Math.round(n);
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  let text = String(raw).replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (!text) return undefined;
  if (rule === 'path') {
    // Path only: the query string may carry tokens (payment links) or click ids.
    text = text.split(/[?#]/)[0].slice(0, 200);
    if (/^\/(pay|kk\/pay)\//.test(text)) text = text.replace(/^(\/(?:kk\/)?pay)\/.*/, '$1/[token]');
    return text.startsWith('/') ? text : undefined;
  }
  if (key === 'booking_id') return BOOKING_ID_RE.test(text) ? text : undefined;
  if (key === 'booking_date') return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
  if (key === 'booking_time') return /^\d{2}:\d{2}$/.test(text) ? text : undefined;
  if (key === 'currency') return text === 'KZT' ? 'KZT' : undefined;
  if (looksPersonal(text)) return undefined;
  if (rule === 'slug') return text.slice(0, 64);
  return text.slice(0, 100);
}

/** Keeps only allow-listed, non-personal parameters. Unknown keys are dropped. */
export function sanitizeParams(input: Record<string, unknown> | undefined | null): EventParams {
  const out: Record<string, string | number> = {};
  if (!input || typeof input !== 'object') return {};
  for (const key of PARAM_KEYS) {
    const value = cleanValue(key, PARAM_RULES[key], (input as Record<string, unknown>)[key]);
    if (value !== undefined) out[key] = value;
  }
  if (out.value !== undefined && out.currency === undefined) out.currency = 'KZT';
  return out as EventParams;
}

// ─── Platform mapping ────────────────────────────────────────────────────────

export type PlatformId = 'gtm' | 'ga4' | 'google_ads' | 'meta' | 'tiktok' | 'reddit' | 'pinterest' | 'x';
export type ConsentCategory = 'analytics' | 'advertising';

/** Which consent category each platform needs before its script may load. */
export const PLATFORM_CATEGORY: Record<PlatformId, ConsentCategory> = {
  gtm: 'analytics',
  ga4: 'analytics',
  google_ads: 'advertising',
  meta: 'advertising',
  tiktok: 'advertising',
  reddit: 'advertising',
  pinterest: 'advertising',
  x: 'advertising',
};

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  gtm: 'Google Tag Manager',
  ga4: 'Google Analytics 4',
  google_ads: 'Google Ads',
  meta: 'Meta Pixel (Facebook / Instagram / Threads)',
  tiktok: 'TikTok Pixel',
  reddit: 'Reddit Pixel',
  pinterest: 'Pinterest Tag',
  x: 'X Pixel',
};

type AnyEvent = AnalyticsEventName | 'booking_confirmed';

export interface MetaMapping {
  event: string;
  /** Not a Meta standard event: sent with fbq('trackCustom'). */
  custom?: boolean;
}

/** Meta standard events (https://developers.facebook.com/docs/meta-pixel/reference). */
export const META_EVENTS: Partial<Record<AnyEvent, MetaMapping>> = {
  page_view: { event: 'PageView' },
  view_service: { event: 'ViewContent' },
  view_package: { event: 'ViewContent' },
  select_package: { event: 'CustomizeProduct' },
  click_book_now: { event: 'ClickBookNow', custom: true },
  click_phone: { event: 'Contact' },
  click_email: { event: 'Contact' },
  click_whatsapp: { event: 'Contact' },
  click_instagram: { event: 'Contact' },
  click_telegram: { event: 'Contact' },
  click_map: { event: 'FindLocation' },
  begin_booking: { event: 'InitiateCheckout' },
  generate_lead: { event: 'Lead' },
  booking_completed: { event: 'Schedule' },
  booking_confirmed: { event: 'Purchase' },
};

/** TikTok standard events (Pixel and Events API 2.0). */
export const TIKTOK_EVENTS: Partial<Record<AnyEvent, string>> = {
  view_service: 'ViewContent',
  view_package: 'ViewContent',
  click_cta: 'ClickButton',
  click_book_now: 'ClickButton',
  click_phone: 'Contact',
  click_email: 'Contact',
  click_whatsapp: 'Contact',
  click_instagram: 'Contact',
  generate_lead: 'SubmitForm',
  begin_booking: 'InitiateCheckout',
  booking_completed: 'PlaceAnOrder',
  booking_confirmed: 'CompletePayment',
};

export interface RedditMapping {
  /** Pixel name (rdt('track', name)); the Conversions API uses the UPPER_SNAKE_CASE form. */
  event: 'PageVisit' | 'ViewContent' | 'Lead' | 'SignUp' | 'AddToCart' | 'Purchase' | 'Custom';
  customEventName?: string;
}

/** Reddit standard conversion events. */
export const REDDIT_EVENTS: Partial<Record<AnyEvent, RedditMapping>> = {
  page_view: { event: 'PageVisit' },
  view_service: { event: 'ViewContent' },
  view_package: { event: 'ViewContent' },
  begin_booking: { event: 'AddToCart' },
  // Free studio tour = sign-up; booking request = lead; confirmed booking = purchase.
  generate_lead: { event: 'SignUp' },
  booking_completed: { event: 'Lead' },
  booking_confirmed: { event: 'Purchase' },
  click_whatsapp: { event: 'Custom', customEventName: 'Contact' },
  click_phone: { event: 'Custom', customEventName: 'Contact' },
};

export function redditApiType(m: RedditMapping): string {
  return m.event.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
}

/** Pinterest standard events (Tag: pintrk('track', name); Conversions API uses the same names). */
export const PINTEREST_EVENTS: Partial<Record<AnyEvent, string>> = {
  page_view: 'pagevisit',
  view_service: 'viewcategory',
  view_package: 'viewcategory',
  play_video: 'watchvideo',
  begin_booking: 'addtocart',
  generate_lead: 'lead',
  booking_completed: 'lead',
  booking_confirmed: 'checkout',
};

/** X conversion events are created in Events Manager; each has its own id (env, see ANALYTICS_SETUP.md). */
export type XEventKey = 'VIEW_CONTENT' | 'CTA' | 'CONTACT' | 'LEAD' | 'BEGIN_BOOKING' | 'BOOKING' | 'PURCHASE';
export const X_EVENTS: Partial<Record<AnyEvent, XEventKey>> = {
  view_service: 'VIEW_CONTENT',
  view_package: 'VIEW_CONTENT',
  click_book_now: 'CTA',
  click_cta: 'CTA',
  click_whatsapp: 'CONTACT',
  click_phone: 'CONTACT',
  generate_lead: 'LEAD',
  begin_booking: 'BEGIN_BOOKING',
  booking_completed: 'BOOKING',
  booking_confirmed: 'PURCHASE',
};

/** Google Ads conversion actions (labels in env). */
export type GoogleAdsKey = 'LEAD' | 'BOOKING' | 'BEGIN' | 'CONTACT';
export const GOOGLE_ADS_EVENTS: Partial<Record<AnyEvent, GoogleAdsKey>> = {
  generate_lead: 'LEAD',
  booking_completed: 'BOOKING',
  begin_booking: 'BEGIN',
  click_whatsapp: 'CONTACT',
  click_phone: 'CONTACT',
};

/** Events worth marking as conversions / key events in the platforms (documentation and diagnostics). */
export const KEY_EVENTS: readonly AnyEvent[] = ['generate_lead', 'booking_completed', 'booking_confirmed', 'begin_booking', 'click_whatsapp', 'click_phone'];
