// Browser adapters: one per platform, all with the same interface. They are
// the only code that talks to vendor SDKs (gtag, fbq, ttq, rdt, twq). The
// analytics layer (client.ts) decides when an adapter may load (consent) and
// what it receives (sanitized internal events).

import type { ConsentState } from './consent';
import { googleConsent } from './consent';
import type { PublicAnalyticsConfig } from './config';
import {
  GOOGLE_ADS_EVENTS,
  META_EVENTS,
  PINTEREST_EVENTS,
  PLATFORM_CATEGORY,
  REDDIT_EVENTS,
  TIKTOK_EVENTS,
  X_EVENTS,
  type AnalyticsEventName,
  type ConsentCategory,
  type EventParams,
  type PlatformId,
} from './events';

export interface TrackedEvent {
  name: AnalyticsEventName;
  params: EventParams;
  /** Unique per event; the same id is sent server-side for de-duplication. */
  eventId: string;
  /** SHA-256 hashes for Google Ads enhanced conversions (only with advertising consent and when enabled). */
  hashedUserData?: { sha256_email_address?: string; sha256_phone_number?: string };
}

export interface BrowserAdapter {
  id: PlatformId;
  category: ConsentCategory;
  /** Inject the vendor script (called once, after consent). */
  load(): void;
  track(event: TrackedEvent): void;
  consent?(state: ConsentState): void;
  /** Whether the vendor global exists (diagnostics). */
  ready(): boolean;
}

type Fn = (...args: unknown[]) => void;
type W = Window & {
  dataLayer?: unknown[];
  gtag?: Fn;
  fbq?: Fn & { callMethod?: Fn; queue?: unknown[]; loaded?: boolean; version?: string; push?: Fn };
  _fbq?: unknown;
  ttq?: Record<string, unknown> & { load?: Fn; page?: Fn; track?: Fn };
  TiktokAnalyticsObject?: string;
  rdt?: Fn & { callQueue?: unknown[]; sendEvent?: Fn };
  twq?: Fn & { exe?: Fn; queue?: unknown[]; version?: string };
  pintrk?: Fn & { queue?: unknown[]; version?: string };
};
const w = () => window as W;

function injectScript(src: string, id: string) {
  if (document.getElementById(id)) return;
  const s = document.createElement('script');
  s.id = id;
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function gtag(...args: unknown[]) {
  const win = w();
  win.dataLayer = win.dataLayer || [];
  if (!win.gtag) {
    win.gtag = function () {
      // eslint-disable-next-line prefer-rest-params -- gtag requires the `arguments` object
      win.dataLayer!.push(arguments);
    };
  }
  win.gtag(...args);
}

let gtagJsLoaded = false;
function loadGtagJs(id: string) {
  if (gtagJsLoaded) return;
  gtagJsLoaded = true;
  injectScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`, 'ss-gtag-js');
  gtag('js', new Date());
}

const valueParams = (p: EventParams) => (p.value !== undefined ? { value: p.value, currency: p.currency ?? 'KZT' } : {});
// Room (service_id on room pages, room_id in the booking funnel) first, then the tariff.
const contentName = (p: EventParams) => p.service_name ?? p.room_name ?? p.package_name;
const contentId = (p: EventParams) => p.service_id ?? p.room_id ?? p.package_id;

// ─── Google Tag Manager ──────────────────────────────────────────────────────

function gtmAdapter(id: string): BrowserAdapter {
  return {
    id: 'gtm',
    category: PLATFORM_CATEGORY.gtm,
    load() {
      const win = w();
      win.dataLayer = win.dataLayer || [];
      win.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      injectScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`, 'ss-gtm-js');
    },
    track(e) {
      // One flat object per event; GTM triggers on `event`, variables read the rest.
      w().dataLayer?.push({ event: e.name, event_id: e.eventId, ...e.params });
    },
    consent(state) {
      w().dataLayer?.push({ event: 'consent_update', consent_analytics: state.analytics, consent_advertising: state.advertising });
    },
    ready: () => Boolean(w().dataLayer?.some((x) => (x as { event?: string })?.event === 'gtm.js')),
  };
}

// ─── Google Analytics 4 ──────────────────────────────────────────────────────

function ga4Adapter(id: string): BrowserAdapter {
  return {
    id: 'ga4',
    category: PLATFORM_CATEGORY.ga4,
    load() {
      loadGtagJs(id);
      // page_view is sent by the analytics layer (once per route), never automatically.
      gtag('config', id, { send_page_view: false });
    },
    track(e) {
      gtag('event', e.name, { ...e.params, event_id: e.eventId, send_to: id });
    },
    ready: () => typeof w().gtag === 'function' && gtagJsLoaded,
  };
}

// ─── Google Ads ──────────────────────────────────────────────────────────────

function googleAdsAdapter(ads: NonNullable<PublicAnalyticsConfig['googleAds']>): BrowserAdapter {
  return {
    id: 'google_ads',
    category: PLATFORM_CATEGORY.google_ads,
    load() {
      loadGtagJs(ads.id);
      gtag('config', ads.id, { send_page_view: false, ...(ads.enhancedConversions ? { allow_enhanced_conversions: true } : {}) });
    },
    track(e) {
      const key = GOOGLE_ADS_EVENTS[e.name];
      const label = key ? ads.labels[key] : undefined;
      if (!label) return;
      if (ads.enhancedConversions && e.hashedUserData) gtag('set', 'user_data', e.hashedUserData);
      gtag('event', 'conversion', { send_to: `${ads.id}/${label}`, ...valueParams(e.params), transaction_id: e.params.transaction_id ?? e.params.booking_id ?? e.eventId });
    },
    ready: () => typeof w().gtag === 'function' && gtagJsLoaded,
  };
}

// ─── Meta Pixel ──────────────────────────────────────────────────────────────

function metaAdapter(pixelId: string): BrowserAdapter {
  return {
    id: 'meta',
    category: PLATFORM_CATEGORY.meta,
    load() {
      const win = w();
      if (!win.fbq) {
        const n = function (...args: unknown[]) {
          if (n.callMethod) n.callMethod(...args);
          else n.queue!.push(args);
        } as NonNullable<W['fbq']>;
        win.fbq = n;
        if (!win._fbq) win._fbq = n;
        n.push = n;
        n.loaded = true;
        n.version = '2.0';
        n.queue = [];
        injectScript('https://connect.facebook.net/en_US/fbevents.js', 'ss-meta-js');
      }
      win.fbq!('consent', 'grant');
      win.fbq!('init', pixelId);
    },
    track(e) {
      const m = META_EVENTS[e.name];
      if (!m) return;
      const data = {
        ...valueParams(e.params),
        ...(contentName(e.params) ? { content_name: contentName(e.params) } : {}),
        ...(contentId(e.params) ? { content_ids: [contentId(e.params)], content_type: 'product' } : {}),
        ...(e.params.service_id || e.params.room_id ? { content_category: 'room' } : e.params.package_id ? { content_category: 'tariff' } : {}),
      };
      w().fbq?.(m.custom ? 'trackCustom' : 'track', m.event, data, { eventID: e.eventId });
    },
    consent(state) {
      w().fbq?.('consent', state.advertising ? 'grant' : 'revoke');
    },
    ready: () => typeof w().fbq === 'function',
  };
}

// ─── TikTok Pixel ────────────────────────────────────────────────────────────

function tiktokAdapter(pixelId: string): BrowserAdapter {
  return {
    id: 'tiktok',
    category: PLATFORM_CATEGORY.tiktok,
    load() {
      const win = w();
      if (win.ttq) return;
      // TikTok base code (queue stub + ttq.load), as published in TikTok Events Manager.
      const name = 'ttq';
      const lib = 'https://analytics.tiktok.com/i18n/pixel/events.js';
      win.TiktokAnalyticsObject = name;
      const queue = [] as unknown as unknown[] & Record<string, unknown>;
      const methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'];
      queue.methods = methods;
      for (const m of methods) queue[m] = (...args: unknown[]) => queue.push([m, ...args]);
      const instance = Object.assign([] as unknown[], { _u: lib });
      queue._i = { [pixelId]: instance };
      queue._t = { [pixelId]: Date.now() };
      queue._o = { [pixelId]: {} };
      win.ttq = queue as W['ttq'];
      injectScript(`${lib}?sdkid=${encodeURIComponent(pixelId)}&lib=${name}`, 'ss-tiktok-js');
      (queue.grantConsent as Fn)();
    },
    track(e) {
      const ttq = w().ttq;
      if (!ttq) return;
      if (e.name === 'page_view') {
        (ttq.page as Fn)();
        return;
      }
      const event = TIKTOK_EVENTS[e.name];
      if (!event) return;
      const id = contentId(e.params);
      (ttq.track as Fn)(
        event,
        {
          ...valueParams(e.params),
          ...(id ? { contents: [{ content_id: id, content_name: contentName(e.params) }], content_type: 'product' } : {}),
        },
        { event_id: e.eventId },
      );
    },
    consent(state) {
      const ttq = w().ttq;
      if (ttq) ((state.advertising ? ttq.grantConsent : ttq.revokeConsent) as Fn)();
    },
    ready: () => Boolean(w().ttq),
  };
}

// ─── Reddit Pixel ────────────────────────────────────────────────────────────

function redditAdapter(pixelId: string): BrowserAdapter {
  return {
    id: 'reddit',
    category: PLATFORM_CATEGORY.reddit,
    load() {
      const win = w();
      if (!win.rdt) {
        const p = function (...args: unknown[]) {
          if (p.sendEvent) p.sendEvent(...args);
          else p.callQueue!.push(args);
        } as NonNullable<W['rdt']>;
        p.callQueue = [];
        win.rdt = p;
        injectScript('https://www.redditstatic.com/ads/pixel.js', 'ss-reddit-js');
      }
      win.rdt!('init', pixelId, { optOut: false, useDecimalCurrencyValues: true });
    },
    track(e) {
      const m = REDDIT_EVENTS[e.name];
      if (!m) return;
      w().rdt?.('track', m.event, {
        conversionId: e.eventId,
        ...(m.customEventName ? { customEventName: m.customEventName } : {}),
        ...valueParams(e.params),
        ...(contentId(e.params) ? { products: [{ id: contentId(e.params), name: contentName(e.params), category: e.params.service_id || e.params.room_id ? 'room' : 'tariff' }] } : {}),
      });
    },
    consent(state) {
      // Reddit has no consent API; revoking stops further calls (adapter is detached by the layer).
      if (!state.advertising) w().rdt?.('disableFirstPartyCookies');
    },
    ready: () => typeof w().rdt === 'function',
  };
}

// ─── Pinterest Tag ───────────────────────────────────────────────────────────

function pinterestAdapter(tagId: string): BrowserAdapter {
  return {
    id: 'pinterest',
    category: PLATFORM_CATEGORY.pinterest,
    load() {
      const win = w();
      if (!win.pintrk) {
        const p = function (...args: unknown[]) {
          p.queue!.push(args);
        } as NonNullable<W['pintrk']>;
        p.queue = [];
        p.version = '3.0';
        win.pintrk = p;
        injectScript('https://s.pinimg.com/ct/core.js', 'ss-pinterest-js');
      }
      win.pintrk!('load', tagId);
    },
    track(e) {
      const name = PINTEREST_EVENTS[e.name];
      const pintrk = w().pintrk;
      if (!pintrk) return;
      if (e.name === 'page_view') pintrk('page');
      if (!name) return;
      pintrk('track', name, {
        event_id: e.eventId,
        ...(e.params.value !== undefined ? { value: e.params.value, currency: e.params.currency ?? 'KZT' } : {}),
        ...(e.params.booking_id ? { order_id: e.params.booking_id } : {}),
        ...(contentId(e.params) ? { line_items: [{ product_id: contentId(e.params), product_name: contentName(e.params) }] } : {}),
      });
    },
    ready: () => typeof w().pintrk === 'function',
  };
}

// ─── X (Twitter) Pixel ───────────────────────────────────────────────────────

function xAdapter(x: NonNullable<PublicAnalyticsConfig['x']>): BrowserAdapter {
  return {
    id: 'x',
    category: PLATFORM_CATEGORY.x,
    load() {
      const win = w();
      if (!win.twq) {
        const s = function (...args: unknown[]) {
          if (s.exe) s.exe(...args);
          else s.queue!.push(args);
        } as NonNullable<W['twq']>;
        s.version = '1.1';
        s.queue = [];
        win.twq = s;
        injectScript('https://static.ads-twitter.com/uwt.js', 'ss-x-js');
      }
      // `config` records the site visit (PageView) itself.
      win.twq!('config', x.pixelId);
    },
    track(e) {
      const key = X_EVENTS[e.name];
      const eventId = key ? x.events[key] : undefined;
      if (!eventId) return;
      w().twq?.('event', eventId, {
        ...valueParams(e.params),
        conversion_id: e.eventId,
        ...(contentId(e.params) ? { contents: [{ content_id: contentId(e.params), content_name: contentName(e.params) }] } : {}),
      });
    },
    ready: () => typeof w().twq === 'function',
  };
}

export function createBrowserAdapters(config: PublicAnalyticsConfig): BrowserAdapter[] {
  const list: BrowserAdapter[] = [];
  if (config.gtmId) list.push(gtmAdapter(config.gtmId));
  if (config.ga4Id) list.push(ga4Adapter(config.ga4Id));
  if (config.googleAds) list.push(googleAdsAdapter(config.googleAds));
  if (config.metaPixelId) list.push(metaAdapter(config.metaPixelId));
  if (config.tiktokPixelId) list.push(tiktokAdapter(config.tiktokPixelId));
  if (config.redditPixelId) list.push(redditAdapter(config.redditPixelId));
  if (config.pinterestTagId) list.push(pinterestAdapter(config.pinterestTagId));
  if (config.x) list.push(xAdapter(config.x));
  return list;
}

/** Consent Mode v2 update for gtag-based tags (GTM, GA4, Google Ads). */
export function updateGoogleConsent(state: ConsentState) {
  gtag('consent', 'update', googleConsent(state));
  gtag('set', 'ads_data_redaction', !state.advertising);
}
