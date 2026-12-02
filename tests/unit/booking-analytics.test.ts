import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publicAnalyticsConfig, serverAnalyticsConfig } from '@/lib/analytics/config';
import { installBrowser } from '../support/fake-browser';

// Booking funnel analytics (lib/analytics/booking.ts) in a fake browser:
// GTM dataLayer payloads per step, no personal data, purchase de-duplication,
// attribution across steps, consent gating, missing ids, re-render safety.

const GTM = publicAnalyticsConfig({ NEXT_PUBLIC_GTM_ID: 'GTM-TEST123', NEXT_PUBLIC_META_PIXEL_ID: '123456789012345' });

async function load() {
  vi.resetModules();
  const client = await import('@/lib/analytics/client');
  const booking = await import('@/lib/analytics/booking');
  return { ...client, ...booking };
}

type Pushed = Record<string, unknown>;
const dataLayer = () => ((globalThis as { dataLayer?: unknown[] }).dataLayer ?? []).filter((x): x is Pushed => typeof x === 'object' && x !== null && !('length' in x));
const events = (name: string) => dataLayer().filter((x) => x.event === name);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('booking funnel events', () => {
  it('every step of the real funnel reaches the GTM dataLayer with a common standard', async () => {
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/book');
    const items = { package_id: 'pro', package_name: 'Pro', room_id: 'small', room_name: 'Малая' };

    a.trackBookingEvent('booking_started', { ...a.stepParams('package'), ...items, value: 30000, currency: 'KZT' });
    a.trackBookingEvent('booking_step_viewed', { ...a.stepParams('package'), ...items });
    a.trackBookingEvent('booking_package_selected', { ...items, value: 30000, currency: 'KZT' });
    a.trackBookingEvent('booking_step_viewed', { ...a.stepParams('room'), ...items });
    a.trackBookingEvent('booking_room_selected', { ...items, participants: 2 });
    a.trackBookingEvent('booking_step_viewed', { ...a.stepParams('date_time'), ...items });
    a.trackBookingEvent('booking_duration_selected', { ...items, duration: 120, value: 45000, currency: 'KZT' });
    a.trackBookingEvent('booking_date_selected', { ...items, selected_date: '2026-12-10' });
    a.trackBookingEvent('booking_time_selected', { ...items, selected_date: '2026-12-10', selected_time: '15:00', duration: 120 });
    a.trackBookingEvent('booking_step_viewed', { ...a.stepParams('customer_details'), ...items });
    a.trackBookingEvent('booking_step_back', { ...a.stepParams('date_time'), previous_step_number: 4 });
    a.trackBookingEvent('customer_details_completed', { ...a.stepParams('customer_details'), ...items, selected_date: '2026-12-10', selected_time: '15:00', duration: 120 });
    a.trackBookingEvent('booking_request_submitted', { ...items, booking_id: 'SS-00042', selected_date: '2026-12-10', selected_time: '15:00', duration: 120, participants: 2, value: 45000, currency: 'KZT' });

    expect(events('booking_step_viewed').map((e) => [e.step_name, e.step_number])).toEqual([
      ['package', 1],
      ['room', 2],
      ['date_time', 3],
      ['customer_details', 4],
    ]);
    expect(events('booking_started')[0]).toMatchObject({ studio_name: 'Shymkent Studio', step_number: 1, package_id: 'pro', room_id: 'small', value: 30000, currency: 'KZT', page_path: '/book' });
    expect(events('booking_time_selected')[0]).toMatchObject({ selected_date: '2026-12-10', selected_time: '15:00', duration: 120 });
    expect(events('booking_step_back')[0]).toMatchObject({ step_name: 'date_time', step_number: 3, previous_step_number: 4 });
    const request = events('booking_request_submitted')[0];
    expect(request).toMatchObject({ booking_id: 'SS-00042', value: 45000, currency: 'KZT' });
    expect(typeof request.event_id).toBe('string');
  });

  it('the payment step: begin_checkout, then payment_success + purchase + booking_completed once the server confirmed', async () => {
    installBrowser('https://shymkent.studio/pay/tok.sig?result=success');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/pay/tok.sig?result=success');
    a.trackBookingEvent('booking_step_viewed', { ...a.stepParams('payment'), booking_id: 'SS-00042' });
    a.trackBookingEvent('begin_checkout', { ...a.stepParams('payment'), booking_id: 'SS-00042', value: 45000, currency: 'KZT' });
    expect(a.reportConfirmedPayment('SS-00042', 45000)).toBe(true);

    expect(events('booking_step_viewed')[0]).toMatchObject({ step_name: 'payment', step_number: 5, page_path: '/pay/[token]' });
    expect(events('begin_checkout')[0]).toMatchObject({ booking_id: 'SS-00042', value: 45000 });
    const purchase = events('purchase')[0];
    expect(purchase).toMatchObject({ transaction_id: 'SS-00042', booking_id: 'SS-00042', value: 45000, currency: 'KZT', event_id: 'purchase-SS-00042' });
    expect(events('payment_success')).toHaveLength(1);
    expect(events('booking_completed')).toHaveLength(1);
  });
});

describe('no personal data', () => {
  it('names, phones and e-mails never reach the dataLayer, even if a component passes them by mistake', async () => {
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/book');
    const leaky = { ...a.stepParams('customer_details'), selected_date: '2026-12-10', selected_time: '15:00', duration: 60, name: 'Айгерим Серикова', phone: '+77001234567', email: 'aigerim@example.kz', comment: 'позвоните 8 700 123 45 67' };
    a.trackBookingEvent('customer_details_completed', leaky as never);
    a.trackBookingEvent('booking_request_submitted', { booking_id: 'SS-00042', room_name: 'Айгерим +7 700 123 45 67', selected_date: '2026-12-10', selected_time: '15:00', duration: 60, participants: 1, currency: 'KZT' });
    // A booking id that is not a public number (an internal id, an e-mail) is dropped.
    a.trackBookingEvent('payment_failed', { booking_id: 'aigerim@example.kz', failure_reason: 'declined' });
    const json = JSON.stringify(dataLayer());
    expect(json).not.toMatch(/Айгерим|Серикова|7001234567|700 123|aigerim|example\.kz/);
    expect(events('customer_details_completed')[0]).toMatchObject({ step_name: 'customer_details' });
    expect(events('payment_failed')[0].booking_id).toBeUndefined();
  });

  it('a click id that is a phone number is dropped', async () => {
    installBrowser('https://shymkent.studio/book?gclid=77001234567');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/book');
    a.trackBookingEvent('booking_started', a.stepParams('package'));
    expect(events('booking_started')[0].gclid).toBeUndefined();
  });
});

describe('purchase is never counted twice', () => {
  it('a second confirmation, a reload or a re-opened payment link does not send another purchase', async () => {
    const first = installBrowser('https://shymkent.studio/pay/tok.sig?result=success');
    let a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/pay/tok.sig?result=success');
    expect(a.reportConfirmedPayment('SS-00042', 45000)).toBe(true);
    expect(a.reportConfirmedPayment('SS-00042', 45000)).toBe(false);
    expect(events('purchase')).toHaveLength(1);

    // Reload: a fresh page with the same browser storage.
    installBrowser('https://shymkent.studio/pay/tok.sig?result=success', '', first);
    a = await load();
    a.initAnalytics(GTM, 'ru');
    a.pageView('/pay/tok.sig?result=success');
    expect(a.purchaseAlreadySent('SS-00042')).toBe(true);
    expect(a.reportConfirmedPayment('SS-00042', 45000)).toBe(false);
    expect(events('purchase')).toHaveLength(0);
    // Another booking is still reported.
    expect(a.reportConfirmedPayment('SS-00043', 20000)).toBe(true);
    expect(events('purchase').map((e) => e.transaction_id)).toEqual(['SS-00043']);
  });

  it('browser and server copies share the purchase event id', async () => {
    const { purchaseEventId } = await import('@/lib/analytics/events');
    expect(purchaseEventId('SS-00042')).toBe('purchase-SS-00042');
  });
});

describe('attribution survives the booking steps', () => {
  it('UTM tags and click ids of the landing page are on the booking events pages later', async () => {
    const fake = installBrowser('https://shymkent.studio/?utm_source=instagram&utm_medium=paid_social&utm_campaign=dec_promo&utm_content=reel_1&utm_term=podcast&fbclid=IwAR-abc123');
    let a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/');

    // Next page of the same visit: no UTM tags in the URL any more.
    installBrowser('https://shymkent.studio/book', 'https://shymkent.studio/', fake);
    a = await load();
    a.initAnalytics(GTM, 'ru');
    a.pageView('/book');
    a.trackBookingEvent('booking_started', a.stepParams('package'));
    a.trackBookingEvent('booking_date_selected', { selected_date: '2026-12-10' });
    expect(events('booking_started')[0]).toMatchObject({ source: 'instagram', medium: 'paid_social', campaign: 'dec_promo', content: 'reel_1', term: 'podcast', fbclid: 'IwAR-abc123' });
    expect(events('booking_date_selected')[0]).toMatchObject({ source: 'instagram', campaign: 'dec_promo' });
    // Click ids only on the conversion-relevant events.
    expect(events('booking_date_selected')[0].fbclid).toBeUndefined();
    expect(a.attributionPayload().lastTouch).toMatchObject({ campaign: 'dec_promo', channel: 'paid' });
  });

  it('click ids stay out of events without advertising consent', async () => {
    installBrowser('https://shymkent.studio/book?utm_source=google&utm_medium=cpc&utm_campaign=search&gclid=Cj0Kabc123');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: false });
    a.pageView('/book');
    a.trackBookingEvent('booking_started', a.stepParams('package'));
    const started = events('booking_started')[0];
    expect(started).toMatchObject({ source: 'google', medium: 'cpc', campaign: 'search' });
    expect(started.gclid).toBeUndefined();
  });
});

describe('consent', () => {
  it('marketing pixels and their events wait for advertising consent', async () => {
    const fake = installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.pageView('/book');
    a.trackBookingEvent('booking_started', a.stepParams('package'));
    expect(fake.scripts).toEqual([]);
    expect(events('booking_started')).toHaveLength(0);
    expect((globalThis as { fbq?: unknown }).fbq).toBeUndefined();

    // Analytics only: GTM loads and gets the event, the Meta Pixel does not load.
    a.setConsent({ analytics: true, advertising: false });
    expect(fake.scripts).toEqual(['https://www.googletagmanager.com/gtm.js?id=GTM-TEST123']);
    expect(events('booking_started')).toHaveLength(1);
    expect((globalThis as { fbq?: unknown }).fbq).toBeUndefined();
  });

  it('after "reject all" nothing is sent anywhere', async () => {
    const fake = installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: false, advertising: false });
    a.pageView('/book');
    a.trackBookingEvent('booking_started', a.stepParams('package'));
    expect(a.reportConfirmedPayment('SS-00042', 45000)).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(fake.scripts).toEqual([]);
    expect(dataLayer().filter((x) => typeof x.event === 'string' && !String(x.event).startsWith('gtm'))).toEqual([]);
    expect(fake.fetches).toEqual([]);
  });
});

describe('without any pixel id', () => {
  it('the funnel runs without errors and without third-party scripts', async () => {
    const fake = installBrowser('https://shymkent.studio/book');
    const a = await load();
    const none = publicAnalyticsConfig({});
    a.initAnalytics(none, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/book');
    expect(() => {
      a.trackBookingEvent('booking_started', a.stepParams('package'));
      a.trackBookingEvent('begin_checkout', { ...a.stepParams('payment'), booking_id: 'SS-00042', value: 1000, currency: 'KZT' });
      a.reportConfirmedPayment('SS-00042', 1000);
    }).not.toThrow();
    expect(fake.scripts).toEqual([]);
    expect(a.analyticsSnapshot().platforms).toEqual([]);
  });

  it('a provider can be switched off without deleting its id (browser tag and Conversions API)', () => {
    const env = { NEXT_PUBLIC_GTM_ID: 'GTM-TEST123', NEXT_PUBLIC_META_PIXEL_ID: '123456789012345', META_CAPI_ACCESS_TOKEN: 'token', NEXT_PUBLIC_ANALYTICS_DISABLED_PROVIDERS: 'meta, tiktok' };
    expect(publicAnalyticsConfig(env)).toMatchObject({ gtmId: 'GTM-TEST123', metaPixelId: null });
    expect(serverAnalyticsConfig(env).meta).toBeNull();
    expect(publicAnalyticsConfig({ ...env, NEXT_PUBLIC_ANALYTICS_DISABLED_PROVIDERS: '' }).metaPixelId).toBe('123456789012345');
  });
});

describe('React re-renders and effects', () => {
  it('a step view with a once-key is sent once however often the effect runs (re-render, Strict Mode)', async () => {
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: false });
    a.pageView('/book');
    for (let i = 0; i < 3; i++) {
      a.trackBookingEvent('booking_started', a.stepParams('package'), { once: 'flow-1:started' });
      a.trackBookingEvent('booking_step_viewed', a.stepParams('package'), { once: 'flow-1:step:1' });
    }
    expect(events('booking_started')).toHaveLength(1);
    expect(events('booking_step_viewed')).toHaveLength(1);
  });

  it('events from the page mount (before analytics starts) are sent once, right after page_view', async () => {
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    // Strict Mode runs the mount effect twice before the provider's effects.
    a.trackBookingEvent('booking_started', a.stepParams('package'), { once: 'flow-1:started' });
    a.trackBookingEvent('booking_started', a.stepParams('package'), { once: 'flow-1:started' });
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: false });
    a.pageView('/book');
    const names = dataLayer().map((x) => x.event).filter((n) => n === 'page_view' || n === 'booking_started');
    expect(names).toEqual(['page_view', 'booking_started']);
  });

  it('after client-side navigation, the new page waits for its own page_view', async () => {
    const fake = installBrowser('https://shymkent.studio/');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: false });
    a.pageView('/');
    (globalThis as unknown as { location: { pathname: string } }).location.pathname = '/book';
    a.trackBookingEvent('booking_started', a.stepParams('package'), { once: 'flow-2:started' });
    expect(events('booking_started')).toHaveLength(0);
    a.pageView('/book');
    expect(events('booking_started')).toHaveLength(1);
    expect(events('booking_started')[0].page_path).toBe('/book');
    expect(fake.scripts).toHaveLength(1);
  });
});

describe('debug output', () => {
  it('no console logs outside development unless explicitly enabled', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    installBrowser('https://shymkent.studio/book');
    const a = await load();
    a.initAnalytics(GTM, 'ru');
    a.setConsent({ analytics: true, advertising: true });
    a.pageView('/book');
    a.trackBookingEvent('booking_started', a.stepParams('package'));
    expect(info).not.toHaveBeenCalled();

    installBrowser('https://shymkent.studio/book?analytics_debug=1');
    const b = await load();
    b.initAnalytics(GTM, 'ru');
    b.setConsent({ analytics: true, advertising: true });
    b.pageView('/book');
    b.trackBookingEvent('booking_started', b.stepParams('package'));
    expect(info).toHaveBeenCalledWith('[analytics] event', expect.objectContaining({ name: 'booking_started' }));
    info.mockRestore();
  });
});
