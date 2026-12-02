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
  // Booking funnel (lib/analytics/booking.ts, docs/BOOKING_FUNNEL_ANALYTICS.md):
  'booking_started',
  'booking_step_viewed',
  'booking_package_selected',
  'booking_room_selected',
  'booking_duration_selected',
  'booking_date_selected',
  'booking_time_selected',
  'booking_step_back',
  'customer_details_completed',
  'booking_request_submitted',
  'booking_abandoned',
  // Payment page (/pay/[token]); the last three only after the server confirmed the payment:
  'begin_checkout',
  'payment_failed',
  'payment_cancelled',
  'payment_success',
  'purchase',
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

/** Measured for the CRM dashboard only (button CTR, reading time); not forwarded to any vendor. */
export const INTERNAL_EVENTS: ReadonlySet<string> = new Set(['cta_impression', 'page_engagement']);

/**
 * Server-side copies (Conversions APIs, outbox job 'marketing.conversion'):
 * the request (same event_id as the browser event) and the purchase — the first
 * payment the studio received for a booking (card via Halyk ePay, or Kaspi / cash recorded in the CRM).
 */
export const SERVER_EVENT_NAMES = ['generate_lead', 'booking_request_submitted', 'purchase'] as const;
export type ServerEventName = (typeof SERVER_EVENT_NAMES)[number];
/** Names used by jobs queued before the booking funnel events were renamed (2026-12). */
export const LEGACY_SERVER_EVENTS: Readonly<Record<string, ServerEventName>> = {
  booking_completed: 'booking_request_submitted',
  booking_confirmed: 'purchase',
};

/** Shared by the browser purchase and its server copy, so every platform counts it once. */
export function purchaseEventId(bookingNumber: string): string {
  return `purchase-${bookingNumber}`;
}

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
  /** Tariff slug, e.g. "pro" (the studio's "service" in the booking funnel). */
  package_id?: string;
  package_name?: string;
  /** Room slug and name in the booking funnel, e.g. "small". */
  room_id?: string;
  room_name?: string;
  studio_name?: string;
  /** Booking funnel step: "package" | "room" | "date_time" | "customer_details" | "payment". */
  step_name?: string;
  step_number?: number;
  /** booking_step_back: the step the visitor left. */
  previous_step_number?: number;
  /** Public request number only ("SS-00012", "T-00003"). */
  booking_id?: string;
  /** Purchase: the booking number (GA4 / Google Ads de-duplicate purchases by it). */
  transaction_id?: string;
  /** YYYY-MM-DD / HH:MM in the studio's time zone (Asia/Almaty). */
  selected_date?: string;
  selected_time?: string;
  /** Minutes. */
  duration?: number;
  participants?: number;
  /** payment_failed / payment_cancelled: "declined", "start_error", … — never a bank message. */
  failure_reason?: string;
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
  /** Visit attribution (UTM tags of the touch that started the visit). */
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
  /** Ad click ids — only with advertising consent (lib/analytics/client.ts attributionParams). */
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  fbclid?: string;
  ttclid?: string;
  rdt_cid?: string;
  twclid?: string;
  epik?: string;
  msclkid?: string;
  yclid?: string;
  locale?: string;
}
export type EventParamKey = keyof EventParams;

type Rule = 'text' | 'slug' | 'int' | 'money' | 'path' | 'token';

const PARAM_RULES: Record<EventParamKey, Rule> = {
  page_path: 'path',
  page_title: 'text',
  page_location_type: 'slug',
  section_name: 'slug',
  service_id: 'slug',
  service_name: 'text',
  package_id: 'slug',
  package_name: 'text',
  room_id: 'slug',
  room_name: 'text',
  studio_name: 'text',
  step_name: 'slug',
  step_number: 'int',
  previous_step_number: 'int',
  booking_id: 'slug',
  transaction_id: 'slug',
  selected_date: 'slug',
  selected_time: 'slug',
  duration: 'int',
  participants: 'int',
  failure_reason: 'slug',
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
  source: 'slug',
  medium: 'slug',
  campaign: 'text',
  content: 'text',
  term: 'text',
  gclid: 'token',
  gbraid: 'token',
  wbraid: 'token',
  fbclid: 'token',
  ttclid: 'token',
  rdt_cid: 'token',
  twclid: 'token',
  epik: 'token',
  msclkid: 'token',
  yclid: 'token',
  locale: 'slug',
};

/** Click-id parameters (sent only with advertising consent). */
export const CLICK_ID_PARAMS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'rdt_cid', 'twclid', 'epik', 'msclkid', 'yclid'] as const satisfies readonly EventParamKey[];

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
  if (key === 'booking_id' || key === 'transaction_id') return BOOKING_ID_RE.test(text) ? text : undefined;
  if (key === 'selected_date') return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
  if (key === 'selected_time') return /^\d{2}:\d{2}$/.test(text) ? text : undefined;
  if (key === 'currency') return text === 'KZT' ? 'KZT' : undefined;
  // Click ids are opaque tokens: letters, digits and . _ - only (no e-mail / phone can pass).
  if (rule === 'token') return /^[\w.-]{4,300}$/.test(text) && !/^\d{7,15}$/.test(text) ? text : undefined;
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

type AnyEvent = AnalyticsEventName;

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
  booking_started: { event: 'StartBooking', custom: true },
  begin_checkout: { event: 'InitiateCheckout' },
  generate_lead: { event: 'Lead' },
  booking_request_submitted: { event: 'Schedule' },
  purchase: { event: 'Purchase' },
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
  begin_checkout: 'InitiateCheckout',
  booking_request_submitted: 'PlaceAnOrder',
  purchase: 'CompletePayment',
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
  booking_started: { event: 'AddToCart' },
  // Free studio tour = sign-up; booking request = lead; paid booking = purchase.
  generate_lead: { event: 'SignUp' },
  booking_request_submitted: { event: 'Lead' },
  purchase: { event: 'Purchase' },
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
  booking_started: 'addtocart',
  generate_lead: 'lead',
  booking_request_submitted: 'lead',
  purchase: 'checkout',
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
  booking_started: 'BEGIN_BOOKING',
  booking_request_submitted: 'BOOKING',
  purchase: 'PURCHASE',
};

/** Google Ads conversion actions (labels in env). */
export type GoogleAdsKey = 'LEAD' | 'BOOKING' | 'BEGIN' | 'CONTACT' | 'PURCHASE';
export const GOOGLE_ADS_EVENTS: Partial<Record<AnyEvent, GoogleAdsKey>> = {
  generate_lead: 'LEAD',
  booking_request_submitted: 'BOOKING',
  booking_started: 'BEGIN',
  purchase: 'PURCHASE',
  click_whatsapp: 'CONTACT',
  click_phone: 'CONTACT',
};

/** Events worth marking as conversions / key events in the platforms (documentation and diagnostics). */
export const KEY_EVENTS: readonly AnyEvent[] = ['generate_lead', 'booking_request_submitted', 'purchase', 'booking_started', 'begin_checkout', 'click_whatsapp', 'click_phone'];
