import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { classifyTouch, nextLastTouch, touchFromLanding, attributionPayloadSchema, type Touch } from '@/lib/analytics/attribution';
import { cspGroups, enabledServerPlatforms, publicAnalyticsConfig, serverAnalyticsConfig } from '@/lib/analytics/config';
import { acceptAllFor, consentBootstrapScript, googleConsent, parseConsent, readConsentCookie, rejectAll, serializeConsent } from '@/lib/analytics/consent';
import { EVENT_NAMES, META_EVENTS, REDDIT_EVENTS, TIKTOK_EVENTS, looksPersonal, redditApiType, sanitizeParams } from '@/lib/analytics/events';
import {
  ga4Request,
  hashEmail,
  hashPhone,
  metaRequest,
  oauth1Header,
  redactSecrets,
  redditRequest,
  skipReason,
  tiktokRequest,
  xRequest,
  type ServerConversion,
} from '@/lib/analytics/server/conversions';
import { overlapShare } from '@/lib/analytics/server/reports';
import { hasPermission, permissionsFor } from '@/lib/auth/permissions';
import { validateEnv } from '@/lib/env-schema';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { securityHeaders } = require('../../security-headers.js');

const SITE = 'shymkent.studio';
const land = (url: string, referrer: string | null = null) => touchFromLanding(new URL(url), referrer, SITE, new Date('2026-11-20T10:00:00Z'));

describe('event parameters never carry personal data', () => {
  it('keeps only allow-listed keys', () => {
    expect(sanitizeParams({ service_id: 'small', name: 'Айгерим', phone: '+77001234567', email: 'a@b.kz', random: 1 })).toEqual({ service_id: 'small' });
  });

  it('drops values that look like an email or a phone number', () => {
    expect(sanitizeParams({ button_name: 'Позвонить +7 777 703 05 01', button_location: 'header' })).toEqual({ button_location: 'header' });
    expect(sanitizeParams({ campaign: 'promo mail@x.kz' })).toEqual({});
    expect(looksPersonal('summer_2026_promo')).toBe(false);
    expect(looksPersonal('8 (700) 123-45-67')).toBe(true);
  });

  it('strips query strings from paths and masks payment tokens', () => {
    expect(sanitizeParams({ page_path: '/book?gclid=abc&utm_source=x' }).page_path).toBe('/book');
    expect(sanitizeParams({ page_path: '/pay/ck123.secret' }).page_path).toBe('/pay/[token]');
    expect(sanitizeParams({ page_path: '/kk/pay/ck123.secret' }).page_path).toBe('/kk/pay/[token]');
  });

  it('accepts only public request numbers as booking_id and real dates/times', () => {
    expect(sanitizeParams({ booking_id: 'SS-00012' }).booking_id).toBe('SS-00012');
    expect(sanitizeParams({ booking_id: 'cuid1234567' }).booking_id).toBeUndefined();
    expect(sanitizeParams({ selected_date: '2026-11-20', selected_time: '15:30' })).toEqual({ selected_date: '2026-11-20', selected_time: '15:30' });
    expect(sanitizeParams({ selected_date: 'tomorrow', selected_time: '3pm' })).toEqual({});
  });

  it('normalises money: whole tenge, KZT by default', () => {
    expect(sanitizeParams({ value: '30000.4' })).toEqual({ value: 30000, currency: 'KZT' });
    expect(sanitizeParams({ value: -5 })).toEqual({});
    expect(sanitizeParams({ value: 100, currency: 'USD' })).toEqual({ value: 100, currency: 'KZT' });
  });

  it('defines every required event', () => {
    for (const e of ['page_view', 'view_section', 'view_service', 'view_package', 'select_service', 'select_package', 'click_cta', 'click_book_now', 'form_start', 'form_submit', 'generate_lead', 'booking_started', 'booking_step_viewed', 'booking_room_selected', 'booking_date_selected', 'booking_time_selected', 'booking_step_back', 'customer_details_completed', 'booking_request_submitted', 'begin_checkout', 'payment_success', 'payment_failed', 'payment_cancelled', 'purchase', 'booking_abandoned', 'booking_completed', 'click_phone', 'click_email', 'click_instagram', 'click_whatsapp', 'click_map', 'view_gallery', 'play_video', 'scroll_depth']) {
      expect(EVENT_NAMES).toContain(e);
    }
  });
});

describe('traffic source classification', () => {
  it('ad click ids mark paid traffic of the right platform', () => {
    expect(land('https://shymkent.studio/?gclid=Cj0KCQabc')!.touch).toMatchObject({ platform: 'google', channel: 'paid', clickIdType: 'gclid' });
    expect(land('https://shymkent.studio/?wbraid=abcd1234')!.touch).toMatchObject({ platform: 'google', channel: 'paid' });
    expect(land('https://shymkent.studio/?ttclid=E.C.P.abc')!.touch).toMatchObject({ platform: 'tiktok', channel: 'paid' });
    expect(land('https://shymkent.studio/?rdt_cid=1234567890')!.touch).toMatchObject({ platform: 'reddit', channel: 'paid' });
    expect(land('https://shymkent.studio/?twclid=2abc3def')!.touch).toMatchObject({ platform: 'x', channel: 'paid' });
    expect(land('https://shymkent.studio/?yclid=12345678')!.touch).toMatchObject({ platform: 'yandex', channel: 'paid' });
  });

  it('fbclid alone is organic (Meta adds it to every outbound link); paid needs utm_medium', () => {
    expect(land('https://shymkent.studio/?fbclid=IwAR123')!.touch).toMatchObject({ platform: 'meta', channel: 'organic_social' });
    expect(land('https://shymkent.studio/?utm_source=instagram&utm_medium=paid_social&utm_campaign=nov&fbclid=IwAR123')!.touch).toMatchObject({
      platform: 'meta',
      channel: 'paid',
      campaign: 'nov',
    });
  });

  it('referrers: search, social, other sites, direct', () => {
    expect(land('https://shymkent.studio/', 'https://www.google.kz/')!.touch).toMatchObject({ platform: 'google', channel: 'organic_search', medium: 'organic' });
    expect(land('https://shymkent.studio/', 'https://yandex.kz/search')!.touch).toMatchObject({ platform: 'yandex', channel: 'organic_search' });
    expect(land('https://shymkent.studio/', 'https://l.instagram.com/')!.touch).toMatchObject({ platform: 'meta', channel: 'organic_social' });
    expect(land('https://shymkent.studio/', 'https://2gis.kz/shymkent')!.touch).toMatchObject({ platform: '2gis', channel: 'organic_social' });
    expect(land('https://shymkent.studio/', 'https://blog.example.org/post')!.touch).toMatchObject({ platform: 'other', channel: 'referral', source: 'blog.example.org' });
    expect(land('https://shymkent.studio/')!.touch).toMatchObject({ platform: 'direct', channel: 'direct' });
  });

  it('internal navigation without campaign data is not a new touch', () => {
    expect(land('https://shymkent.studio/book', 'https://shymkent.studio/pricing')).toBeNull();
    expect(land('https://shymkent.studio/book?utm_source=newsletter&utm_medium=email', 'https://shymkent.studio/')!.touch.channel).toBe('email');
  });

  it('keeps click ids separately and validates them', () => {
    expect(land('https://shymkent.studio/?gclid=abc"><script>')!.clickIds).toEqual({});
    expect(land('https://shymkent.studio/?gclid=Cj0K-abc_1.2')!.clickIds).toEqual({ gclid: 'Cj0K-abc_1.2' });
  });

  it('last non-direct click: a direct visit does not erase a recent campaign', () => {
    const paid = land('https://shymkent.studio/?gclid=Cj0Kabc')!.touch;
    const direct: Touch = { at: '2026-11-25T10:00:00.000Z', landingPath: '/', platform: 'direct', channel: 'direct' };
    expect(nextLastTouch(paid, direct, new Date('2026-11-25T10:00:00Z'))).toBe(paid);
    expect(nextLastTouch(paid, direct, new Date('2027-03-30T10:00:00Z'))).toBe(direct);
    const organic = land('https://shymkent.studio/', 'https://www.google.com/')!.touch;
    expect(nextLastTouch(paid, organic)).toBe(organic);
  });

  it('classifies utm-only paid campaigns', () => {
    expect(classifyTouch({ utm: { utm_source: 'tiktok', utm_medium: 'cpc' }, clickIds: {}, referrerHost: null })).toEqual({ platform: 'tiktok', channel: 'paid' });
    expect(classifyTouch({ utm: { utm_source: 'reddit', utm_medium: 'paid' }, clickIds: {}, referrerHost: null })).toEqual({ platform: 'reddit', channel: 'paid' });
  });

  it('the attribution payload from the browser is validated, invalid → ignored (never fails a booking)', () => {
    expect(attributionPayloadSchema.parse({ visitorId: '<script>' })).toBeUndefined();
    expect(attributionPayloadSchema.parse(undefined)).toBeUndefined();
    expect(attributionPayloadSchema.parse({ consent: { analytics: true, advertising: false }, eventId: 'abcdef12-3456' })).toMatchObject({ eventId: 'abcdef12-3456' });
  });
});

describe('consent', () => {
  it('round-trips the cookie value and rejects other versions', () => {
    const s = { version: 1, analytics: true, advertising: false, updatedAt: 1763600000000 };
    expect(serializeConsent(s)).toBe('1.a1.m0.1763600000000');
    expect(parseConsent(serializeConsent(s))).toEqual(s);
    expect(parseConsent('2.a1.m1.1763600000000')).toBeNull();
    expect(parseConsent('garbage')).toBeNull();
    expect(readConsentCookie('lang=kk; ss_consent=1.a0.m1.1763600000000')).toMatchObject({ analytics: false, advertising: true });
  });

  it('maps to Google Consent Mode v2 (all optional storage denied without a decision)', () => {
    expect(googleConsent(null)).toMatchObject({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', security_storage: 'granted' });
    expect(googleConsent({ analytics: true, advertising: false })).toMatchObject({ analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied' });
    expect(googleConsent({ analytics: true, advertising: true })).toMatchObject({ ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
  });

  it('Global Privacy Control keeps advertising off for "accept all"', () => {
    expect(acceptAllFor(true)).toMatchObject({ analytics: true, advertising: false });
    expect(acceptAllFor(false)).toMatchObject({ analytics: true, advertising: true });
    expect(rejectAll()).toMatchObject({ analytics: false, advertising: false });
  });

  it('the head script sets defaults to denied before any tag', () => {
    const js = consentBootstrapScript();
    expect(js).toContain("gtag('consent','default'");
    expect(js).toContain("ad_user_data:'denied'");
    expect(js).toContain('wait_for_update');
    expect(() => new Function(js)).not.toThrow();
  });
});

describe('configuration', () => {
  const env = {
    NEXT_PUBLIC_GTM_ID: 'GTM-ABC1234',
    NEXT_PUBLIC_GA4_MEASUREMENT_ID: 'G-ABCDEF1234',
    NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-123456789',
    NEXT_PUBLIC_GOOGLE_ADS_LABEL_BOOKING: 'AbCdEfGh123',
    NEXT_PUBLIC_META_PIXEL_ID: '123456789012345',
    NEXT_PUBLIC_TIKTOK_PIXEL_ID: 'C1234567890ABCDEFGHI',
    NEXT_PUBLIC_REDDIT_PIXEL_ID: 'a2_abcd1234',
    NEXT_PUBLIC_X_PIXEL_ID: 'oka17',
    NEXT_PUBLIC_X_EVENT_PURCHASE: 'tw-oka17-oka18',
  };

  it('reads valid public ids and ignores malformed ones', () => {
    const c = publicAnalyticsConfig(env);
    expect(c).toMatchObject({ gtmId: 'GTM-ABC1234', ga4Id: 'G-ABCDEF1234', metaPixelId: '123456789012345', redditPixelId: 'a2_abcd1234', consentMode: 'basic', firstParty: true });
    expect(c.googleAds).toEqual({ id: 'AW-123456789', labels: { BOOKING: 'AbCdEfGh123' }, enhancedConversions: false });
    expect(c.x).toEqual({ pixelId: 'oka17', events: { PURCHASE: 'tw-oka17-oka18' } });
    expect(publicAnalyticsConfig({ NEXT_PUBLIC_GTM_ID: 'UA-1234', NEXT_PUBLIC_META_PIXEL_ID: 'abc' })).toMatchObject({ gtmId: null, metaPixelId: null });
    expect(cspGroups(publicAnalyticsConfig({}))).toEqual({ google: false, meta: false, tiktok: false, reddit: false, x: false, pinterest: false });
  });

  it('server platforms need both the pixel id and the token', () => {
    expect(enabledServerPlatforms(serverAnalyticsConfig(env))).toEqual([]);
    const full = serverAnalyticsConfig({
      ...env,
      META_CAPI_ACCESS_TOKEN: 'meta-token-xyz',
      TIKTOK_EVENTS_API_ACCESS_TOKEN: 'tt-token-xyz',
      REDDIT_CONVERSIONS_ACCESS_TOKEN: 'rd-token-xyz',
      GA4_API_SECRET: 'ga4-secret-xyz',
      X_ADS_CONSUMER_KEY: 'ck',
      X_ADS_CONSUMER_SECRET: 'cs',
      X_ADS_ACCESS_TOKEN: 'at',
    });
    // X needs all four keys.
    expect(enabledServerPlatforms(full)).toEqual(['meta', 'tiktok', 'reddit', 'ga4']);
    expect(full.meta?.apiVersion).toBe('v26.0');
  });

  it('env check flags malformed ids, secrets in NEXT_PUBLIC_* and partial X keys', () => {
    const base = { NODE_ENV: 'test' as const, DATABASE_URL: 'postgresql://u:p@localhost:5432/db', AUTH_SECRET: 'x'.repeat(10) + 'abcdefghijklmnopqrstuvwxyz' };
    const report = validateEnv({ ...base, NEXT_PUBLIC_GTM_ID: 'GTM-', NEXT_PUBLIC_META_CAPI_TOKEN: 'leak', X_ADS_CONSUMER_KEY: 'k' } as NodeJS.ProcessEnv);
    expect(report.errors.join('\n')).toMatch(/NEXT_PUBLIC_GTM_ID/);
    expect(report.errors.join('\n')).toMatch(/NEXT_PUBLIC_META_CAPI_TOKEN: secrets must never/);
    expect(report.errors.join('\n')).toMatch(/X Conversion API is partly configured/);
    expect(validateEnv(base as NodeJS.ProcessEnv).errors).toEqual([]);
  });

  it('CSP allows a vendor only when it is configured', () => {
    const csp = (analytics?: object) => securityHeaders({ isProd: true, https: true, analytics })[0].value as string;
    expect(csp()).not.toMatch(/googletagmanager|facebook|tiktok|reddit|twitter/);
    const meta = csp({ meta: true });
    expect(meta).toMatch(/script-src [^;]*https:\/\/connect\.facebook\.net/);
    expect(meta).not.toMatch(/googletagmanager/);
    const google = csp({ google: true });
    expect(google).toMatch(/script-src [^;]*https:\/\/\*\.googletagmanager\.com/);
    expect(google).toMatch(/connect-src [^;]*https:\/\/\*\.google-analytics\.com/);
    expect(google).toMatch(/frame-src [^;]*https:\/\/td\.doubleclick\.net/);
  });
});

describe('platform event mapping', () => {
  it('uses standard events: Meta, TikTok, Reddit', () => {
    expect(META_EVENTS.page_view?.event).toBe('PageView');
    expect(META_EVENTS.view_service?.event).toBe('ViewContent');
    expect(META_EVENTS.generate_lead?.event).toBe('Lead');
    expect(META_EVENTS.booking_request_submitted?.event).toBe('Schedule');
    expect(META_EVENTS.purchase?.event).toBe('Purchase');
    expect(META_EVENTS.begin_checkout?.event).toBe('InitiateCheckout');
    // Only the purchase is a Purchase: payment_success / booking_completed are GA4 / GTM events.
    expect(META_EVENTS.payment_success).toBeUndefined();
    expect(META_EVENTS.booking_completed).toBeUndefined();
    expect(TIKTOK_EVENTS.generate_lead).toBe('SubmitForm');
    expect(TIKTOK_EVENTS.click_book_now).toBe('ClickButton');
    expect(TIKTOK_EVENTS.click_whatsapp).toBe('Contact');
    expect(TIKTOK_EVENTS.purchase).toBe('CompletePayment');
    expect(redditApiType(REDDIT_EVENTS.page_view!)).toBe('PAGE_VISIT');
    expect(redditApiType(REDDIT_EVENTS.booking_started!)).toBe('ADD_TO_CART');
    expect(redditApiType(REDDIT_EVENTS.purchase!)).toBe('PURCHASE');
    expect(redditApiType(REDDIT_EVENTS.generate_lead!)).toBe('SIGN_UP');
  });
});

describe('server-side conversion requests', () => {
  const config = serverAnalyticsConfig({
    NEXT_PUBLIC_META_PIXEL_ID: '123456789012345',
    META_CAPI_ACCESS_TOKEN: 'meta-secret-token',
    META_TEST_EVENT_CODE: 'TEST123',
    NEXT_PUBLIC_TIKTOK_PIXEL_ID: 'C1234567890ABCDEFGHI',
    TIKTOK_EVENTS_API_ACCESS_TOKEN: 'tt-secret-token',
    NEXT_PUBLIC_REDDIT_PIXEL_ID: 'a2_abcd1234',
    REDDIT_CONVERSIONS_ACCESS_TOKEN: 'rd-secret-token',
    NEXT_PUBLIC_GA4_MEASUREMENT_ID: 'G-ABCDEF1234',
    GA4_API_SECRET: 'ga-secret',
    NEXT_PUBLIC_X_PIXEL_ID: 'oka17',
    NEXT_PUBLIC_X_EVENT_BOOKING: 'tw-oka17-ab12c',
    X_ADS_CONSUMER_KEY: 'ck',
    X_ADS_CONSUMER_SECRET: 'cs',
    X_ADS_ACCESS_TOKEN: 'at',
    X_ADS_ACCESS_TOKEN_SECRET: 'ats',
  });
  const conv: ServerConversion = {
    event: 'booking_request_submitted',
    eventId: 'evt-1234-5678',
    eventTime: new Date('2026-11-20T10:00:00Z'),
    sourceUrl: 'https://shymkent.studio/book',
    value: 30000,
    currency: 'KZT',
    orderId: 'SS-00012',
    contentId: 'pro',
    contentName: 'Pro',
    clickIds: { rdt_cid: 'rdt-click-1', ttclid: 'tt-click-1', twclid: 'tw-click-1' },
    browserIds: { fbp: 'fb.1.1763600000000.123456', fbc: 'fb.1.1763600000000.IwAR1', ttp: 'ttp-cookie', userAgent: 'Mozilla/5.0' },
    consentAnalytics: true,
    consentAds: true,
  };

  it('Meta: same event_id as the pixel, token in the body, no personal data', () => {
    const r = metaRequest(conv, config.meta!);
    expect(r.url).toBe('https://graph.facebook.com/v26.0/123456789012345/events');
    expect(r.url).not.toContain('token');
    const body = JSON.parse(r.body);
    expect(body).toMatchObject({ access_token: 'meta-secret-token', test_event_code: 'TEST123' });
    expect(body.data[0]).toMatchObject({
      event_name: 'Schedule',
      event_id: 'evt-1234-5678',
      action_source: 'website',
      event_time: 1795168800,
      user_data: { fbp: 'fb.1.1763600000000.123456', fbc: 'fb.1.1763600000000.IwAR1', client_user_agent: 'Mozilla/5.0' },
      custom_data: { value: 30000, currency: 'KZT', order_id: 'SS-00012', content_ids: ['pro'] },
    });
    expect(body.data[0].user_data.em).toBeUndefined();
  });

  it('Meta: hashed email / phone only when provided (opt-in)', () => {
    const body = JSON.parse(metaRequest({ ...conv, hashedEmail: hashEmail(' A@B.kz '), hashedPhone: hashPhone('+77001234567') }, config.meta!).body);
    expect(body.data[0].user_data.em[0]).toBe(hashEmail('a@b.kz'));
    expect(body.data[0].user_data.ph[0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('TikTok Events API 2.0', () => {
    const r = tiktokRequest(conv, config.tiktok!);
    expect(r.url).toBe('https://business-api.tiktok.com/open_api/v1.3/event/track/');
    expect(r.headers['Access-Token']).toBe('tt-secret-token');
    const body = JSON.parse(r.body);
    expect(body).toMatchObject({ event_source: 'web', event_source_id: 'C1234567890ABCDEFGHI' });
    expect(body.data[0]).toMatchObject({ event: 'PlaceAnOrder', event_id: 'evt-1234-5678', user: { ttclid: 'tt-click-1', ttp: 'ttp-cookie' }, properties: { value: 30000, currency: 'KZT' } });
  });

  it('Reddit Conversions API v3: millisecond time, upper-case type, conversion_id for de-duplication', () => {
    const r = redditRequest(conv, config.reddit!);
    expect(r.url).toBe('https://ads-api.reddit.com/api/v3/pixels/a2_abcd1234/conversion_events');
    expect(r.headers.Authorization).toBe('Bearer rd-secret-token');
    const event = JSON.parse(r.body).data.events[0];
    expect(event).toMatchObject({ event_at: 1795168800000, action_source: 'WEBSITE', type: { tracking_type: 'LEAD' }, click_id: 'rdt-click-1', metadata: { conversion_id: 'evt-1234-5678', value: 30000 } });
  });

  it('X Conversion API: event id from Events Manager, conversion_id = pixel de-duplication key, OAuth 1.0a', () => {
    const r = xRequest(conv, config.x!, { nonce: 'abc', timestamp: 1763632800 });
    expect(r.url).toBe('https://ads-api.x.com/12/measurement/conversions/oka17');
    expect(r.headers.Authorization).toMatch(/^OAuth oauth_consumer_key="ck", oauth_nonce="abc", oauth_signature_method="HMAC-SHA1", oauth_timestamp="1763632800", oauth_token="at", oauth_version="1.0", oauth_signature="[^"]+"$/);
    const c = JSON.parse(r.body).conversions[0];
    expect(c).toMatchObject({ event_id: 'tw-oka17-ab12c', conversion_id: 'evt-1234-5678', identifiers: [{ twclid: 'tw-click-1' }], value: '30000.00', price_currency: 'KZT' });
  });

  it('OAuth 1.0a signature matches the published reference example', () => {
    // Example from the X/Twitter developer docs "Creating a signature".
    const header = oauth1Header(
      'POST',
      'https://api.twitter.com/1.1/statuses/update.json?include_entities=true',
      {
        consumerKey: 'xvz1evFS4wEEPTGEFPHBog',
        consumerSecret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
        accessToken: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
        accessTokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE',
      },
      'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg',
      1318622958,
      { status: 'Hello Ladies + Gentlemen, a signed OAuth request!' },
    );
    expect(header).toContain(`oauth_signature="${encodeURIComponent('hCtSmYh+iHYCEqBWrE7C7hYmtUk=')}"`);
    expect(createHmac).toBeTypeOf('function');
  });

  it('GA4 Measurement Protocol only for the purchase (the browser already sends the rest)', () => {
    expect(skipReason('ga4', conv, config)).toBe('browser_sends_this_event');
    const confirmed = { ...conv, event: 'purchase' as const, browserIds: { gaClientId: '123.456' } };
    expect(skipReason('ga4', confirmed, config)).toBeNull();
    const r = ga4Request(confirmed, config.ga4!, true);
    expect(r.url).toMatch(/^https:\/\/www\.google-analytics\.com\/debug\/mp\/collect\?measurement_id=G-ABCDEF1234&api_secret=ga-secret$/);
    expect(JSON.parse(r.body)).toMatchObject({ client_id: '123.456', events: [{ name: 'purchase', params: { transaction_id: 'SS-00012', value: 30000, currency: 'KZT' } }] });
  });

  it('nothing is sent without advertising consent or a usable identifier', () => {
    expect(skipReason('meta', { ...conv, consentAds: false }, config)).toBe('no_advertising_consent');
    expect(skipReason('reddit', { ...conv, clickIds: {} }, config)).toBe('no_identifier');
    expect(skipReason('x', { ...conv, clickIds: {} }, config)).toBe('no_identifier');
    expect(skipReason('x', { ...conv, event: 'generate_lead' }, config)).toBe('no_event_id');
    expect(skipReason('meta', { ...conv, browserIds: {} }, config)).toBe('no_user_agent');
    expect(skipReason('tiktok', conv, serverAnalyticsConfig({}))).toBe('not_configured');
    expect(skipReason('meta', conv, config)).toBeNull();
  });

  it('redacts tokens from error messages', () => {
    expect(redactSecrets('meta responded 400: invalid meta-secret-token', config)).toBe('meta responded 400: invalid [redacted]');
    expect(redactSecrets('url ?access_token=abc&x=1', config)).toBe('url ?access_token=[redacted]&x=1');
  });
});

describe('ad spend and roles', () => {
  it('spend overlapping a period counts proportionally', () => {
    expect(overlapShare({ dateFrom: '2026-11-01', dateTo: '2026-11-30' }, { firstDay: '2026-11-01', lastDay: '2026-11-30' })).toBe(1);
    expect(overlapShare({ dateFrom: '2026-11-01', dateTo: '2026-11-30' }, { firstDay: '2026-11-24', lastDay: '2026-11-30' })).toBeCloseTo(7 / 30);
    expect(overlapShare({ dateFrom: '2026-10-01', dateTo: '2026-10-31' }, { firstDay: '2026-11-01', lastDay: '2026-11-30' })).toBe(0);
  });

  it('ANALYST sees only analytics; settings, secrets, payments and users stay closed', () => {
    expect(permissionsFor('ANALYST')).toEqual(['analytics:view']);
    for (const p of ['dashboard:view', 'leads:view', 'clients:view', 'bookings:view', 'payments:view', 'settings:view', 'integrations:view', 'users:manage', 'analytics:manage', 'activity:view'] as const) {
      expect(hasPermission('ANALYST', p)).toBe(false);
    }
    expect(hasPermission('OWNER', 'analytics:manage')).toBe(true);
    expect(hasPermission('ADMIN', 'analytics:manage')).toBe(true);
    expect(hasPermission('MANAGER', 'analytics:view')).toBe(false);
  });
});

describe('bot filter of the first-party collector', () => {
  it('drops crawlers everywhere and headless browsers outside local verification runs', async () => {
    const { isBot } = await import('@/lib/analytics/server/collect');
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)', {})).toBe(true);
    expect(isBot(null, {})).toBe(true);
    expect(isBot('Mozilla/5.0 (Macintosh) HeadlessChrome/153.0', {})).toBe(true);
    expect(isBot('Mozilla/5.0 (Macintosh) HeadlessChrome/153.0', { APP_ENV: 'local' })).toBe(false);
    expect(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1', {})).toBe(false);
  });
});
