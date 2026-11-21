import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publicAnalyticsConfig } from '@/lib/analytics/config';

// The browser analytics layer, run against a minimal fake browser (no jsdom):
// consent gating, de-duplication, replay after consent, attribution payload.

type Store = Map<string, string>;
function storage(map: Store) {
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  };
}

interface FakeBrowser {
  scripts: string[];
  beacons: string[];
  fetches: { url: string; body: string }[];
  jar: Map<string, string>;
  local: Store;
  reloads: number;
}

function installBrowser(url: string, referrer = ''): FakeBrowser {
  const fake: FakeBrowser = { scripts: [], beacons: [], fetches: [], jar: new Map(), local: new Map(), reloads: 0 };
  const u = new URL(url);
  const head = { appendChild: (el: { src?: string; id?: string }) => (fake.scripts.push(el.src ?? ''), el) };
  const created: Record<string, unknown> = {};
  const document = {
    title: 'SHYMKENT STUDIO',
    referrer,
    head,
    visibilityState: 'visible',
    documentElement: { scrollHeight: 2000 },
    get cookie() {
      return [...fake.jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(value: string) {
      const [pair, ...attrs] = value.split(';');
      const [name, ...rest] = pair.split('=');
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim()))) fake.jar.delete(name.trim());
      else fake.jar.set(name.trim(), rest.join('='));
    },
    getElementById: (id: string) => created[id] ?? null,
    createElement: () => ({}),
  };
  const location = { href: u.href, hostname: u.hostname, pathname: u.pathname, search: u.search, protocol: u.protocol, origin: u.origin, reload: () => void fake.reloads++ };
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', document);
  vi.stubGlobal('location', location);
  vi.stubGlobal('localStorage', storage(fake.local));
  vi.stubGlobal('sessionStorage', storage(new Map()));
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Test', sendBeacon: (_u: string, b: Blob) => (void b.text().then((t) => fake.beacons.push(t)), true) });
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('addEventListener', () => undefined);
  vi.stubGlobal('fetch', async (u: string, init: { body: string }) => {
    fake.fetches.push({ url: u, body: init.body });
    return new Response(null, { status: 204 });
  });
  delete (globalThis as Record<string, unknown>).dataLayer;
  delete (globalThis as Record<string, unknown>).gtag;
  delete (globalThis as Record<string, unknown>).fbq;
  delete (globalThis as Record<string, unknown>)._fbq;
  return fake;
}

const CONFIG = publicAnalyticsConfig({ NEXT_PUBLIC_GA4_MEASUREMENT_ID: 'G-TEST12345', NEXT_PUBLIC_META_PIXEL_ID: '123456789012345' });

async function load() {
  vi.resetModules();
  return import('@/lib/analytics/client');
}

const dataLayer = () => ((globalThis as { dataLayer?: unknown[] }).dataLayer ?? []).map((x) => Array.from(x as ArrayLike<unknown>));
const gaEvents = (name?: string) => dataLayer().filter((a) => a[0] === 'event' && (!name || a[1] === name));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('analytics layer in the browser', () => {
  it('loads nothing and sends nothing before consent; replays this page after consent', async () => {
    const fake = installBrowser('https://shymkent.studio/?utm_source=google&utm_medium=cpc&utm_campaign=nov&gclid=Cj0Kabc');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.pageView('/');
    a.track('view_package', { package_id: 'pro', package_name: 'Pro' });
    expect(fake.scripts).toEqual([]);
    expect(gaEvents()).toEqual([]);
    expect(a.analyticsSnapshot().pending).toBe(2);

    a.setConsent({ analytics: true, advertising: false });
    // GA4 (analytics) loads, Meta (advertising) does not.
    expect(fake.scripts).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-TEST12345']);
    expect(gaEvents('page_view')).toHaveLength(1);
    expect(gaEvents('view_package')[0][2]).toMatchObject({ package_id: 'pro', traffic_source: 'google_ads', campaign: 'nov', page_path: '/' });
    expect((globalThis as { fbq?: unknown }).fbq).toBeUndefined();
    // Consent Mode v2 update reached gtag.
    expect(dataLayer().find((x) => x[0] === 'consent' && x[1] === 'update')?.[2]).toMatchObject({ analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied' });
    expect(fake.jar.get('ss_consent')).toMatch(/^1\.a1\.m0\.\d+$/);
  });

  it('sends page_view once per route and `once` events once per page', async () => {
    installBrowser('https://shymkent.studio/pricing');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.setConsent({ analytics: true, advertising: false });
    a.pageView('/pricing');
    a.pageView('/pricing'); // re-render / Strict Mode
    a.track('view_section', { section_name: 'pricing' }, { once: 'pricing' });
    a.track('view_section', { section_name: 'pricing' }, { once: 'pricing' });
    expect(gaEvents('page_view')).toHaveLength(1);
    expect(gaEvents('view_section')).toHaveLength(1);
    a.pageView('/rooms');
    a.track('view_section', { section_name: 'pricing' }, { once: 'pricing' });
    expect(gaEvents('page_view')).toHaveLength(2);
    expect(gaEvents('view_section')).toHaveLength(2);
  });

  it('never puts personal data into dataLayer', async () => {
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.track('form_submit', { form_name: 'booking', name: 'Айгерим', phone: '+77001234567', email: 'a@b.kz', button_name: '87001234567' } as Record<string, unknown>);
    const json = JSON.stringify(dataLayer());
    expect(json).not.toMatch(/Айгерим|7001234567|a@b\.kz/);
  });

  it('uses the same event_id for the pixel and the server copy', async () => {
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    const fbq = vi.fn();
    (globalThis as { fbq?: unknown }).fbq = fbq;
    const id = a.newEventId();
    a.track('booking_completed', { booking_id: 'SS-00012', value: 30000 }, { eventId: id });
    expect(fbq).toHaveBeenCalledWith('track', 'Schedule', expect.objectContaining({ value: 30000, currency: 'KZT' }), { eventID: id });
    expect(a.attributionPayload(id).eventId).toBe(id);
  });

  it('attribution payload: click ids only with advertising consent', async () => {
    installBrowser('https://shymkent.studio/?gclid=Cj0Kabc123&utm_source=google&utm_medium=cpc');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.setConsent({ analytics: true, advertising: false });
    let p = a.attributionPayload();
    expect(p.consent).toEqual({ analytics: true, advertising: false });
    expect(p.lastTouch).toMatchObject({ platform: 'google', channel: 'paid' });
    expect(p.firstTouch).toMatchObject({ platform: 'google' });
    expect(p.clickIds).toBeUndefined();
    a.setConsent({ analytics: true, advertising: true });
    p = a.attributionPayload();
    expect(p.clickIds).toEqual({ gclid: 'Cj0Kabc123' });
    expect(p.browserIds?.userAgent).toBe('Mozilla/5.0 Test');
  });

  it('without any consent only the current visit source goes with a request', async () => {
    installBrowser('https://shymkent.studio/?utm_source=tiktok&utm_medium=paid_social&ttclid=E.C.P.abc');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    const p = a.attributionPayload('evt-12345678');
    expect(p).toEqual({ consent: { analytics: false, advertising: false }, lastTouch: expect.objectContaining({ platform: 'tiktok', channel: 'paid' }), eventId: 'evt-12345678' });
  });

  it('first-party events are batched to /api/analytics/collect only with analytics consent', async () => {
    const fake = installBrowser('https://shymkent.studio/');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.pageView('/');
    a.setConsent({ analytics: false, advertising: false });
    a.flush();
    expect(fake.fetches).toEqual([]);

    const fake2 = installBrowser('https://shymkent.studio/');
    const b = await load();
    b.initAnalytics(CONFIG, 'kk');
    b.setConsent({ analytics: true, advertising: false });
    b.pageView('/');
    b.track('click_whatsapp', { button_location: 'header' });
    b.flush();
    expect(fake2.fetches).toHaveLength(1);
    const body = JSON.parse(fake2.fetches[0].body);
    expect(body.session).toMatchObject({ isNew: true, locale: 'kk', device: 'mobile' });
    expect(body.events.map((e: { name: string }) => e.name)).toEqual(['page_view', 'click_whatsapp']);
  });

  it('withdrawing consent clears stored ids and reloads (scripts cannot be unloaded)', async () => {
    const fake = installBrowser('https://shymkent.studio/?gclid=Cj0Kabc123');
    const a = await load();
    a.initAnalytics(CONFIG, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    expect(fake.local.get('ss_cids')).toBeTruthy();
    fake.jar.set('_fbp', 'fb.1.1.1');
    a.setConsent({ analytics: true, advertising: false });
    expect(fake.local.get('ss_cids')).toBeUndefined();
    expect(fake.jar.has('_fbp')).toBe(false);
    expect(fake.reloads).toBe(1);
  });
});
