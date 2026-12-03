// The analytics layer of the public site (browser only).
//
//   component ──track(name, params)──▶ sanitize + enrich + de-duplicate
//                                        │
//                       consent? ────────┼──▶ adapters (GTM, GA4, Ads, Meta, TikTok, Reddit, X)
//                                        └──▶ first-party collector (/api/analytics/collect → CRM dashboard)
//
// Nothing optional loads, and nothing is stored beyond the current visit,
// until the visitor allows it in the cookie banner. Events of the current page
// that happened before the decision are replayed once the visitor consents.

import { createBrowserAdapters, updateGoogleConsent, type BrowserAdapter, type TrackedEvent } from './browser-adapters';
import { touchFromLanding, nextLastTouch, type AttributionPayload, type ClickIds, type Touch } from './attribution';
import { CONSENT_COOKIE, CONSENT_MAX_AGE_DAYS, parseConsent, serializeConsent, type ConsentState } from './consent';
import type { PublicAnalyticsConfig } from './config';
import { CLICK_ID_PARAMS, INTERNAL_EVENTS, sanitizeParams, type AnalyticsEventName, type EventParams, type PlatformId } from './events';

const KEYS = {
  visitTouch: 'ss_touch',
  visitor: 'ss_vid',
  firstTouch: 'ss_ft',
  lastTouch: 'ss_lt',
  session: 'ss_sess',
  clickIds: 'ss_cids',
  debug: 'ss_analytics_debug',
  log: 'ss_analytics_log',
  exclude: 'ss_analytics_exclude',
} as const;

const SESSION_IDLE_MS = 30 * 60_000;
const CLICK_ID_DAYS = 90;
const PENDING_LIMIT = 40;
const LOG_LIMIT = 60;

export interface TrackOptions {
  /** De-duplication key: the event is sent once per page view ('page') or per visit ('session'). */
  once?: string;
  scope?: 'page' | 'session';
  /** Reuse an id generated earlier (e.g. sent to the server for Conversions API de-duplication). */
  eventId?: string;
  hashedUserData?: TrackedEvent['hashedUserData'];
}

interface State {
  config: PublicAnalyticsConfig | null;
  locale: string;
  consent: ConsentState | null;
  gpc: boolean;
  adapters: BrowserAdapter[];
  loaded: Set<PlatformId>;
  pending: TrackedEvent[];
  oncePage: Set<string>;
  onceSession: Set<string>;
  lastPageKey: string | null;
  /** Path of the last page_view: events of a newly opened page wait for its page_view. */
  lastPagePath: string | null;
  early: { name: AnalyticsEventName; params: Record<string, unknown>; opts: TrackOptions }[];
  outbox: { name: string; path: string; params: EventParams; at: string }[];
  flushTimer: ReturnType<typeof setTimeout> | null;
  listeners: Set<(c: ConsentState | null) => void>;
  initialized: boolean;
}

const state: State = {
  config: null,
  locale: 'ru',
  consent: null,
  gpc: false,
  adapters: [],
  loaded: new Set(),
  pending: [],
  oncePage: new Set(),
  onceSession: new Set(),
  lastPageKey: null,
  lastPagePath: null,
  early: [],
  outbox: [],
  flushTimer: null,
  listeners: new Set(),
  initialized: false,
};

// ─── Small storage helpers (storage may be blocked: never throw) ─────────────

function get(store: 'local' | 'session', key: string): string | null {
  try {
    return (store === 'local' ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}
function set(store: 'local' | 'session', key: string, value: string) {
  try {
    (store === 'local' ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}
function del(store: 'local' | 'session', key: string) {
  try {
    (store === 'local' ? localStorage : sessionStorage).removeItem(key);
  } catch {
    /* storage unavailable */
  }
}
function getJson<T>(store: 'local' | 'session', key: string): T | null {
  const raw = get(store, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function newEventId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// ─── Consent ─────────────────────────────────────────────────────────────────

export function readStoredConsent(): ConsentState | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]*)`));
  return parseConsent(m ? decodeURIComponent(m[1]) : null);
}

export function getConsent(): ConsentState | null {
  return state.consent;
}

export function hasGlobalPrivacyControl(): boolean {
  return typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

export function onConsentChange(listener: (c: ConsentState | null) => void): () => void {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

const VENDOR_COOKIES = /^(_ga|_gid|_gat|_gcl_|_fbp|_fbc|_ttp|_tt_|_rdt_|_twclid|_epik|_pin_unauth|_pinterest_ct|muc_ads|personalization_id|__oppref)/;

function clearVendorCookies() {
  const host = location.hostname;
  const domains = [host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0].trim();
    if (!VENDOR_COOKIES.test(name)) continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; Path=/; Domain=${d}`;
    document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
}

/** Saves the visitor's choice, applies it to every tag and replays this page's events. */
export function setConsent(choice: { analytics: boolean; advertising: boolean }) {
  const previous = state.consent;
  const next: ConsentState = { version: 1, analytics: choice.analytics, advertising: choice.advertising, updatedAt: Date.now() };
  state.consent = next;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(serializeConsent(next))}; Max-Age=${CONSENT_MAX_AGE_DAYS * 86400}; Path=/; SameSite=Lax${secure}`;

  if (!next.analytics) {
    for (const k of [KEYS.visitor, KEYS.firstTouch, KEYS.lastTouch, KEYS.session]) del('local', k);
  }
  if (!next.advertising) del('local', KEYS.clickIds);
  if (state.config) {
    updateGoogleConsent(next);
    for (const a of state.adapters) if (state.loaded.has(a.id)) a.consent?.(next);
  }
  persistTouches();
  persistClickIds();
  for (const l of state.listeners) l(next);

  // Scripts cannot be unloaded: after withdrawing a category, clear its cookies and reload.
  const withdrew = previous && ((previous.analytics && !next.analytics) || (previous.advertising && !next.advertising));
  if (withdrew) {
    clearVendorCookies();
    location.reload();
    return;
  }
  loadAllowedAdapters();
  runAllowedSnippets();
  const replay = state.pending.splice(0);
  for (const e of replay) dispatch(e, true);
}

function allowed(adapter: BrowserAdapter): boolean {
  const c = state.consent;
  const google = adapter.id === 'gtm' || adapter.id === 'ga4' || adapter.id === 'google_ads';
  if (google && state.config?.consentMode === 'advanced') return true;
  if (!c) return false;
  if (adapter.id === 'gtm') return c.analytics || c.advertising;
  return adapter.category === 'analytics' ? c.analytics : c.advertising;
}

function loadAllowedAdapters() {
  for (const a of state.adapters) {
    if (state.loaded.has(a.id) || !allowed(a)) continue;
    try {
      a.load();
      state.loaded.add(a.id);
      if (state.consent) a.consent?.(state.consent);
    } catch (error) {
      debugLog('adapter_error', { adapter: a.id, error: String(error) });
    }
  }
}

// ─── Attribution ─────────────────────────────────────────────────────────────

function captureLanding() {
  const landing = touchFromLanding(new URL(location.href), document.referrer || null, location.hostname, new Date(), state.config?.extraClickParams ?? []);
  if (!landing) return;
  // A reload / bookmark within the same visit (no referrer) is not a new source.
  const previous = getJson<Touch>('session', KEYS.visitTouch);
  if (previous && landing.touch.channel === 'direct') return;
  set('session', KEYS.visitTouch, JSON.stringify(landing.touch));
  if (Object.keys(landing.clickIds).length) set('session', 'ss_cids_pending', JSON.stringify(landing.clickIds));
  persistTouches(landing.touch);
}

function persistTouches(touch?: Touch) {
  if (!state.consent?.analytics) return;
  const visit = touch ?? getJson<Touch>('session', KEYS.visitTouch);
  if (!visit) return;
  if (!get('local', KEYS.firstTouch)) set('local', KEYS.firstTouch, JSON.stringify(visit));
  set('local', KEYS.lastTouch, JSON.stringify(nextLastTouch(getJson<Touch>('local', KEYS.lastTouch), visit)));
}

function persistClickIds() {
  if (!state.consent?.advertising) return;
  const pending = getJson<ClickIds>('session', 'ss_cids_pending');
  if (!pending) return;
  const stored = getJson<{ at: number; ids: ClickIds }>('local', KEYS.clickIds);
  set('local', KEYS.clickIds, JSON.stringify({ at: Date.now(), ids: { ...(stored?.ids ?? {}), ...pending } }));
}

function currentTouch(): Touch | null {
  return getJson<Touch>('session', KEYS.visitTouch) ?? (state.consent?.analytics ? getJson<Touch>('local', KEYS.lastTouch) : null);
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Attribution sent with a booking / tour request. Identifiers only as far as consent allows. */
export function attributionPayload(eventId?: string): AttributionPayload {
  const c = state.consent;
  const payload: AttributionPayload = { consent: { analytics: Boolean(c?.analytics), advertising: Boolean(c?.advertising) } };
  const last = currentTouch();
  if (last) payload.lastTouch = last;
  if (eventId) payload.eventId = eventId;
  if (c?.analytics) {
    const first = getJson<Touch>('local', KEYS.firstTouch);
    if (first) payload.firstTouch = first;
    const visitor = get('local', KEYS.visitor);
    if (visitor) payload.visitorId = visitor;
    const session = getJson<{ id: string }>('local', KEYS.session);
    if (session?.id) payload.sessionId = session.id;
  }
  if (c?.advertising) {
    const stored = getJson<{ at: number; ids: ClickIds }>('local', KEYS.clickIds);
    const fresh = stored && Date.now() - stored.at < CLICK_ID_DAYS * 86_400_000 ? stored.ids : {};
    const merged = { ...fresh, ...(getJson<ClickIds>('session', 'ss_cids_pending') ?? {}) };
    const ids = Object.fromEntries(Object.entries(merged).filter((e): e is [string, string] => typeof e[1] === 'string'));
    if (Object.keys(ids).length) payload.clickIds = ids;
    const ga = readCookie('_ga')?.match(/^GA\d\.\d\.(\d+\.\d+)$/)?.[1];
    const browserIds: NonNullable<AttributionPayload['browserIds']> = { userAgent: navigator.userAgent.slice(0, 400) };
    if (ga) browserIds.gaClientId = ga;
    const fbp = readCookie('_fbp');
    if (fbp) browserIds.fbp = fbp;
    const fbc = readCookie('_fbc') ?? (ids.fbclid ? `fb.1.${Date.now()}.${ids.fbclid}` : null);
    if (fbc) browserIds.fbc = fbc;
    const ttp = readCookie('_ttp');
    if (ttp) browserIds.ttp = ttp;
    const epik = readCookie('_epik') ?? ids.epik;
    if (epik) browserIds.epik = epik;
    payload.browserIds = browserIds;
  } else if (c?.analytics) {
    const ga = readCookie('_ga')?.match(/^GA\d\.\d\.(\d+\.\d+)$/)?.[1];
    if (ga) payload.browserIds = { gaClientId: ga };
  }
  return payload;
}

/** Ad click ids of this visitor for event parameters — only with advertising consent. */
export function clickIdParams(): Partial<Record<(typeof CLICK_ID_PARAMS)[number], string>> {
  if (!state.consent?.advertising) return {};
  const stored = getJson<{ at: number; ids: ClickIds }>('local', KEYS.clickIds);
  const fresh = stored && Date.now() - stored.at < CLICK_ID_DAYS * 86_400_000 ? stored.ids : {};
  const ids = { ...fresh, ...(getJson<ClickIds>('session', 'ss_cids_pending') ?? {}) };
  const out: Partial<Record<(typeof CLICK_ID_PARAMS)[number], string>> = {};
  for (const key of CLICK_ID_PARAMS) if (typeof ids[key] === 'string') out[key] = ids[key];
  return out;
}

// ─── First-party collection (CRM dashboard) ─────────────────────────────────

function firstPartyEnabled(): boolean {
  return Boolean(state.config?.firstParty && state.consent?.analytics && get('local', KEYS.exclude) !== '1');
}

function visitorSession(): { id: string; visitorId: string; isNew: boolean } | null {
  if (!state.consent?.analytics) return null;
  let visitorId = get('local', KEYS.visitor);
  const isNewVisitor = !visitorId;
  if (!visitorId) {
    visitorId = newEventId();
    set('local', KEYS.visitor, visitorId);
  }
  const now = Date.now();
  let session = getJson<{ id: string; lastAt: number; isNew: boolean }>('local', KEYS.session);
  if (!session || now - session.lastAt > SESSION_IDLE_MS) {
    session = { id: newEventId(), lastAt: now, isNew: isNewVisitor };
    // A visit that starts later on this page (after 30 idle minutes) is a direct visit.
    if (!getJson<Touch>('session', KEYS.visitTouch)) {
      set('session', KEYS.visitTouch, JSON.stringify({ at: new Date().toISOString(), landingPath: location.pathname, platform: 'direct', channel: 'direct' } satisfies Touch));
    }
  } else {
    session.lastAt = now;
  }
  set('local', KEYS.session, JSON.stringify(session));
  return { id: session.id, visitorId, isNew: session.isNew };
}

function deviceType(): string {
  const w = window.innerWidth;
  return w < 768 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
}

function queueFirstParty(e: TrackedEvent) {
  if (!firstPartyEnabled()) return;
  state.outbox.push({ name: e.name, path: e.params.page_path ?? location.pathname, params: e.params, at: new Date().toISOString() });
  if (state.outbox.length >= 15) flush();
  else if (!state.flushTimer) state.flushTimer = setTimeout(flush, 4000);
}

/** Sends queued events (also on page hide). */
export function flush(useBeacon = false) {
  if (state.flushTimer) clearTimeout(state.flushTimer);
  state.flushTimer = null;
  if (!state.outbox.length) return;
  const session = visitorSession();
  if (!session) {
    state.outbox = [];
    return;
  }
  const events = state.outbox.splice(0, 20);
  const body = JSON.stringify({
    session: { ...session, touch: currentTouch(), locale: state.locale, device: deviceType() },
    events,
  });
  try {
    // keepalive lets the request finish after the page is gone (also on pagehide).
    if (typeof fetch === 'function') {
      void fetch('/api/analytics/collect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'same-origin' }).catch(() => undefined);
    } else if (useBeacon && navigator.sendBeacon) {
      // text/plain is CORS-safelisted, so every browser accepts the beacon; the server parses JSON anyway.
      navigator.sendBeacon('/api/analytics/collect', new Blob([body], { type: 'text/plain' }));
    }
  } catch {
    /* analytics must never break the page */
  }
  if (state.outbox.length) flush(useBeacon);
}

// ─── Debug log (diagnostics in the CRM read it from this browser) ────────────

/** Debug log: always in `next dev`; in production only after opening any page with ?analytics_debug=1 (no console output otherwise). */
export function isDebug(): boolean {
  return process.env.NODE_ENV === 'development' || get('local', KEYS.debug) === '1';
}

function debugLog(kind: string, data: Record<string, unknown>) {
  if (!isDebug()) return;
  console.info(`[analytics] ${kind}`, data);
  if (get('local', KEYS.debug) !== '1') return;
  const log = getJson<unknown[]>('local', KEYS.log) ?? [];
  log.unshift({ kind, at: new Date().toISOString(), ...data });
  set('local', KEYS.log, JSON.stringify(log.slice(0, LOG_LIMIT)));
}

// ─── Tracking ────────────────────────────────────────────────────────────────

function dispatch(e: TrackedEvent, replay = false) {
  const sentTo: string[] = [];
  // Impressions and reading time stay first-party (CRM dashboard only).
  for (const a of INTERNAL_EVENTS.has(e.name) ? [] : state.adapters) {
    if (!state.loaded.has(a.id) || !allowed(a)) continue;
    try {
      a.track(e);
      sentTo.push(a.id);
    } catch (error) {
      debugLog('adapter_error', { adapter: a.id, error: String(error) });
    }
  }
  queueFirstParty(e);
  debugLog(replay ? 'event_replayed' : 'event', { name: e.name, event_id: e.eventId, params: e.params, sent_to: sentTo, first_party: firstPartyEnabled() });
}

/**
 * Records an event. Returns its event_id. Safe to call during render effects:
 * with `once`, repeated calls (re-renders, React Strict Mode) send it once.
 */
export function track(name: AnalyticsEventName, params: Record<string, unknown> = {}, opts: TrackOptions = {}): string {
  const eventId = opts.eventId ?? newEventId();
  if (typeof window === 'undefined') return eventId;
  // A page's own effects run before the analytics layer starts / records the page_view:
  // keep those events and send them right after the page_view (pageView below).
  if (name !== 'page_view' && (!state.initialized || (state.lastPagePath !== null && state.lastPagePath !== location.pathname))) {
    if (state.early.length < PENDING_LIMIT) state.early.push({ name, params: { page_path: location.pathname, ...params }, opts: { ...opts, eventId } });
    return eventId;
  }
  if (opts.once) {
    const set = opts.scope === 'session' ? state.onceSession : state.oncePage;
    const key = `${name}:${opts.once}`;
    if (set.has(key)) return eventId;
    set.add(key);
  }
  const touch = currentTouch();
  const clean = sanitizeParams({
    page_path: location.pathname,
    page_title: document.title,
    locale: state.locale,
    traffic_source: touch ? (touch.channel === 'paid' ? `${touch.platform}_ads` : touch.platform) : undefined,
    source: touch?.source,
    medium: touch?.medium,
    campaign: touch?.campaign,
    content: touch?.content,
    term: touch?.term,
    ...params,
  });
  const event: TrackedEvent = { name, params: clean, eventId, ...(opts.hashedUserData ? { hashedUserData: opts.hashedUserData } : {}) };
  if (!state.consent && state.config?.consentMode !== 'advanced') {
    if (state.pending.length < PENDING_LIMIT) state.pending.push(event);
    debugLog('event_pending_consent', { name, event_id: eventId });
    return eventId;
  }
  dispatch(event);
  return eventId;
}

/** One page_view per URL (path + query); client-side navigation calls it once per route. */
export function pageView(pageKey: string) {
  if (state.lastPageKey === pageKey) return;
  state.lastPageKey = pageKey;
  state.lastPagePath = location.pathname;
  state.oncePage.clear();
  state.pending = state.pending.filter((e) => e.name !== 'page_view');
  track('page_view', { page_location_type: pageKind(location.pathname) });
  // Events the page recorded before its page_view (mount effects), in their order.
  for (const e of state.early.splice(0)) track(e.name, e.params, e.opts);
}

function pageKind(path: string): string {
  const p = path.replace(/^\/kk(?=\/|$)/, '') || '/';
  if (p === '/') return 'home';
  return p.split('/')[1] || 'other';
}

/** SHA-256 hex of a normalised email / phone (Google Ads enhanced conversions). */
export async function sha256(value: string): Promise<string | undefined> {
  try {
    const data = new TextEncoder().encode(value);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}

export function wantsEnhancedConversions(): boolean {
  return Boolean(state.config?.googleAds?.enhancedConversions && state.consent?.advertising);
}

// ─── Init ────────────────────────────────────────────────────────────────────

export function initAnalytics(config: PublicAnalyticsConfig, locale: string) {
  state.locale = locale;
  if (state.initialized) return;
  state.initialized = true;
  state.config = config;
  state.gpc = hasGlobalPrivacyControl();
  state.adapters = createBrowserAdapters(config);
  state.consent = readStoredConsent();
  if (new URLSearchParams(location.search).get('analytics_debug') === '1') set('local', KEYS.debug, '1');
  captureLanding();
  persistClickIds();
  loadAllowedAdapters();
  runAllowedSnippets();
  addEventListener('pagehide', () => flush(true));
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(true);
  });
  debugLog('init', { platforms: state.adapters.map((a) => a.id), consent: state.consent, gpc: state.gpc, consent_mode: config.consentMode });
}

/** For the diagnostics page and tests. */
export function analyticsSnapshot() {
  return {
    initialized: state.initialized,
    consent: state.consent,
    gpc: state.gpc,
    platforms: state.adapters.map((a) => ({ id: a.id, category: a.category, loaded: state.loaded.has(a.id), ready: state.loaded.has(a.id) && a.ready() })),
    pending: state.pending.length,
  };
}

// ─── Snippets from the CRM (Пиксели и коды, landing pages) ───────────────────

interface Snippet {
  id: string;
  placement: 'head' | 'body';
  category: 'necessary' | 'analytics' | 'advertising';
  code: string;
}
const snippetQueue = new Map<string, Snippet>();
const injected = new Set<string>();

function snippetAllowed(s: Snippet): boolean {
  if (s.category === 'necessary') return true;
  const c = state.consent;
  return s.category === 'analytics' ? Boolean(c?.analytics) : Boolean(c?.advertising);
}

/** Inserts the HTML of a snippet; <script> tags are recreated so the browser runs them. <noscript> parts are skipped (they would bypass consent). */
function injectSnippet(s: Snippet) {
  if (injected.has(s.id)) return;
  injected.add(s.id);
  const template = document.createElement('template');
  template.innerHTML = s.code;
  const target = s.placement === 'head' ? document.head : document.body;
  for (const node of Array.from(template.content.childNodes)) {
    if (node.nodeName === 'NOSCRIPT') continue;
    if (node.nodeName === 'SCRIPT') {
      const old = node as HTMLScriptElement;
      const el = document.createElement('script');
      for (const attr of Array.from(old.attributes)) el.setAttribute(attr.name, attr.value);
      el.text = old.text;
      el.setAttribute('data-ss-snippet', s.id);
      target.appendChild(el);
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      (node as Element).setAttribute('data-ss-snippet', s.id);
      target.appendChild(node);
    }
  }
  debugLog('snippet', { id: s.id, placement: s.placement, category: s.category });
}

/** The payment page never runs codes entered in the CRM: only the built-in, sanitised adapters measure it. */
function snippetsBlockedHere(): boolean {
  return /^\/(kk\/)?pay\//.test(location.pathname);
}

function runAllowedSnippets() {
  if (snippetsBlockedHere()) return;
  for (const s of snippetQueue.values()) if (snippetAllowed(s)) injectSnippet(s);
}

/** Registers snippets (global ones from the layout, page ones from a landing page). Safe to call repeatedly. */
export function registerSnippets(list: Snippet[]) {
  if (typeof window === 'undefined') return;
  for (const s of list) if (s.code?.trim()) snippetQueue.set(s.id, s);
  if (state.initialized) runAllowedSnippets();
}

export const CONSENT_SETTINGS_EVENT = 'ss:open-consent-settings';
export function openConsentSettings() {
  window.dispatchEvent(new Event(CONSENT_SETTINGS_EVENT));
}

export const STORAGE_KEYS = KEYS;
