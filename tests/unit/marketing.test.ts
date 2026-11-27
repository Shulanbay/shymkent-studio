import { describe, expect, it } from 'vitest';
import { classifyTouch, touchFromLanding } from '@/lib/analytics/attribution';
import { cspGroups } from '@/lib/analytics/config';
import { INTERNAL_EVENTS, PINTEREST_EVENTS } from '@/lib/analytics/events';
import { pinterestRequest, redactSecrets, skipReason, type ServerConversion } from '@/lib/analytics/server/conversions';
import { hasPermission } from '@/lib/auth/permissions';
import { blockSchema, blocksSchema, defaultBlock, duplicateTrackingIds, landingMetaSchema, landingPath, starterBlocks, trackingIds, BLOCK_TYPES } from '@/lib/landing/blocks';
import { EMPTY_TRACKING, activeSnippets, effectiveEnv, mergedPublicConfig, mergedServerConfig, snippetHosts, trackingSettingsSchema } from '@/lib/marketing/tracking';
const { buildCsp } = require('../../security-headers.js');

describe('Пиксели и коды: settings schema and merge with the environment', () => {
  it('empty settings are valid and change nothing', () => {
    expect(trackingSettingsSchema.parse({})).toEqual(EMPTY_TRACKING);
    const env = { NEXT_PUBLIC_META_PIXEL_ID: '123456789012345' };
    expect(effectiveEnv(env, EMPTY_TRACKING)).toEqual(env);
  });

  it('validates ids with readable Russian messages', () => {
    const r = trackingSettingsSchema.safeParse({ gtmId: 'UA-1', metaPixelId: 'abc', pinterestTagId: '12', xEvents: { LEAD: 'bad' } });
    expect(r.success).toBe(false);
    const messages = r.success ? [] : r.error.issues.map((i) => i.message);
    expect(messages).toEqual(expect.arrayContaining(['GTM: формат GTM-XXXXXXX', 'Meta Pixel: только цифры', 'Pinterest Tag: 10–16 цифр', 'Событие X: формат tw-xxxxx-yyyyy']));
  });

  it('a CRM value wins over the environment; empty CRM fields keep the environment value', () => {
    const settings = trackingSettingsSchema.parse({ metaPixelId: '999999999999999', pinterestTagId: '2612345678901', googleAdsLabels: { BOOKING: 'AbCdEfGh' }, googleAdsId: 'AW-123456789' });
    const pub = mergedPublicConfig({ NEXT_PUBLIC_META_PIXEL_ID: '123456789012345', NEXT_PUBLIC_TIKTOK_PIXEL_ID: 'C1234567890ABCDEFGHI' }, settings);
    expect(pub.metaPixelId).toBe('999999999999999');
    expect(pub.tiktokPixelId).toBe('C1234567890ABCDEFGHI');
    expect(pub.pinterestTagId).toBe('2612345678901');
    expect(pub.googleAds?.labels.BOOKING).toBe('AbCdEfGh');
    expect(cspGroups(pub)).toMatchObject({ meta: true, tiktok: true, pinterest: true, google: true });
  });

  it('server tokens from the CRM enable the Conversions APIs', () => {
    const settings = trackingSettingsSchema.parse({ pinterestTagId: '2612345678901' });
    const srv = mergedServerConfig({}, settings, { PINTEREST_CONVERSIONS_ACCESS_TOKEN: 'pina_token', PINTEREST_AD_ACCOUNT_ID: '549755885175' });
    expect(srv.pinterest).toEqual({ adAccountId: '549755885175', accessToken: 'pina_token' });
    expect(mergedServerConfig({}, settings, {}).pinterest).toBeNull();
  });

  it('snippets: disabled and empty ones never run; domains are detected for the CSP', () => {
    const list = trackingSettingsSchema.parse({
      snippets: [
        { id: 'sn000001', name: 'ChatGPT Ads', platform: 'ChatGPT Ads', placement: 'head', category: 'advertising', code: '<script src="https://cdn.example-ads.com/p.js"></script>', enabled: true },
        { id: 'sn000002', name: 'Off', platform: '', placement: 'body', category: 'analytics', code: '<script>1</script>', enabled: false },
        { id: 'sn000003', name: 'Empty', platform: '', placement: 'body', category: 'analytics', code: '   ', enabled: true },
      ],
    }).snippets;
    expect(activeSnippets(list).map((s) => s.name)).toEqual(['ChatGPT Ads']);
    expect(snippetHosts('<script src="https://mc.yandex.ru/metrika/tag.js"></script><img src="//px.ads.linkedin.com/x.gif">')).toEqual(['mc.yandex.ru', 'px.ads.linkedin.com']);
  });

  it('rejects bad CSP domains and click parameters', () => {
    expect(trackingSettingsSchema.safeParse({ cspHosts: ['https://ok.example.com', "evil.com 'unsafe-eval'"] }).success).toBe(false);
    expect(trackingSettingsSchema.safeParse({ customClickIdParams: ['li_fat_id'] }).success).toBe(true);
    expect(trackingSettingsSchema.safeParse({ customClickIdParams: ['a b'] }).success).toBe(false);
  });
});

describe('dynamic CSP', () => {
  it('adds the hosts of enabled vendors and the marketer domains, ignores junk', () => {
    const csp: string = buildCsp({ isProd: true, https: true, analytics: { pinterest: true }, extraHosts: ['mc.yandex.ru', '*.openai.com', "x.com 'unsafe-eval'", 'https://cdn.example.com'] });
    const script = csp.split(';').find((d) => d.trim().startsWith('script-src'))!;
    expect(script).toContain('https://s.pinimg.com');
    expect(script).toContain('https://mc.yandex.ru');
    expect(script).toContain('https://*.openai.com');
    expect(script).toContain('https://cdn.example.com');
    expect(csp).not.toContain("'unsafe-eval'");
    expect(buildCsp({ isProd: true, https: true })).not.toContain('pinimg');
  });
});

describe('Pinterest Conversions API', () => {
  const conv: ServerConversion = {
    event: 'booking_confirmed',
    eventId: 'evt-pin-0001',
    eventTime: new Date('2026-11-26T10:00:00Z'),
    sourceUrl: 'https://shymkent.studio/book',
    value: 30000,
    currency: 'KZT',
    orderId: 'SS-00042',
    contentId: 'pro',
    contentName: 'Pro',
    clickIds: { epik: 'dj0yJnU9abcdef' },
    browserIds: { userAgent: 'Mozilla/5.0' },
    consentAnalytics: true,
    consentAds: true,
  };
  const cfg = { adAccountId: '549755885175', accessToken: 'pina_secret_token' };

  it('builds the v5 events request with the click id and no personal data', () => {
    const r = pinterestRequest(conv, cfg);
    expect(r.url).toBe('https://api.pinterest.com/v5/ad_accounts/549755885175/events');
    expect(r.headers.Authorization).toBe('Bearer pina_secret_token');
    const body = JSON.parse(r.body);
    const ev = body.data[0];
    expect(ev.event_name).toBe(PINTEREST_EVENTS.booking_confirmed);
    expect(ev.event_id).toBe('evt-pin-0001');
    expect(ev.action_source).toBe('web');
    expect(ev.user_data.click_id).toBe('dj0yJnU9abcdef');
    expect(JSON.stringify(body)).not.toMatch(/@|\+7/);
    expect(pinterestRequest(conv, cfg, true).url).toMatch(/\?test=true$/);
  });

  it('is skipped without advertising consent or without any identifier', () => {
    const config = { pinterest: cfg } as unknown as Parameters<typeof skipReason>[2];
    expect(skipReason('pinterest', conv, config)).toBeNull();
    expect(skipReason('pinterest', { ...conv, consentAds: false }, config)).toBe('no_advertising_consent');
    expect(skipReason('pinterest', { ...conv, clickIds: {}, browserIds: { userAgent: 'x' } }, config)).not.toBeNull();
  });

  it('the token never appears in logs', () => {
    expect(redactSecrets('Bearer pina_secret_token failed', { ...({} as object), pinterest: cfg } as never)).not.toContain('pina_secret_token');
  });

  it('internal CRM events are never sent to vendors', () => {
    expect(INTERNAL_EVENTS.has('cta_impression')).toBe(true);
    expect(INTERNAL_EVENTS.has('page_engagement')).toBe(true);
    expect(PINTEREST_EVENTS).not.toHaveProperty('cta_impression');
  });
});

describe('ChatGPT Ads and AI assistants', () => {
  const site = 'shymkent.studio';
  it('utm_source=chatgpt and the oppref click id → ChatGPT', () => {
    const r = touchFromLanding(new URL('https://shymkent.studio/?utm_source=chatgpt&utm_medium=cpc&oppref=abc12345'), null, site, new Date(), ['oppref']);
    expect(r?.touch.platform).toBe('chatgpt');
    expect(r?.clickIds.oppref).toBe('abc12345');
  });
  it('a visit from chatgpt.com without tags is the AI assistants channel', () => {
    expect(classifyTouch({ utm: {}, clickIds: {}, referrerHost: 'chatgpt.com' })).toEqual({ platform: 'chatgpt', channel: 'ai_assistant' });
    expect(classifyTouch({ utm: {}, clickIds: {}, referrerHost: 'www.perplexity.ai' }).channel).toBe('ai_assistant');
  });
  it('Pinterest epik click id → paid Pinterest', () => {
    const r = touchFromLanding(new URL('https://shymkent.studio/lp?epik=dj0yJnU9abcdef'), null, site);
    expect(r?.touch).toMatchObject({ platform: 'pinterest', channel: 'paid' });
  });
  it('custom click parameters are captured only when configured', () => {
    const url = new URL('https://shymkent.studio/?li_fat_id=abcd1234');
    expect(touchFromLanding(url, null, site, new Date(), [])?.clickIds).toEqual({});
    expect(touchFromLanding(url, null, site, new Date(), ['li_fat_id'])?.clickIds.li_fat_id).toBe('abcd1234');
  });
});

describe('landing builder: blocks and addresses', () => {
  it('every block type has a valid default in both languages', () => {
    for (const type of BLOCK_TYPES) {
      for (const locale of ['ru', 'kk'] as const) expect(blockSchema.safeParse(defaultBlock(type, locale)).success, `${type}/${locale}`).toBe(true);
    }
    expect(blocksSchema.safeParse(starterBlocks('kk')).success).toBe(true);
  });

  it('button links and ids are validated', () => {
    const hero = defaultBlock('hero');
    const bad = { ...hero, ctas: [{ label: 'X', href: 'javascript:alert(1)', trackingId: 'hero-book', style: 'primary' }] };
    expect(blockSchema.safeParse(bad).success).toBe(false);
    const badId = { ...hero, ctas: [{ label: 'X', href: '/book', trackingId: 'Кнопка 1', style: 'primary' }] };
    expect(blockSchema.safeParse(badId).success).toBe(false);
    for (const href of ['/book', '#form', 'https://wa.me/77777030501', 'tel:+77777030501', 'mailto:hi@shymkent.studio']) {
      expect(blockSchema.safeParse({ ...hero, ctas: [{ label: 'X', href, trackingId: 'hero-x', style: 'primary' }] }).success, href).toBe(true);
    }
  });

  it('images only from the site or https', () => {
    const g = defaultBlock('gallery');
    expect(blockSchema.safeParse({ ...g, images: [{ src: '/images/rooms/large.jpg', alt: '' }] }).success).toBe(true);
    expect(blockSchema.safeParse({ ...g, images: [{ src: 'http://insecure.example/a.jpg', alt: '' }] }).success).toBe(false);
    expect(blockSchema.safeParse({ ...g, images: [{ src: '/images/../.env', alt: '' }] }).success).toBe(false);
  });

  it('duplicate button ids on a page are found', () => {
    const a = defaultBlock('hero');
    const b = defaultBlock('cta');
    const blocks = [a, { ...b, ctas: [{ label: 'X', href: '/book', trackingId: 'hero-book', style: 'primary' as const }] }];
    expect(trackingIds(blocks)).toEqual(['hero-book', 'hero-book']);
    expect(duplicateTrackingIds(blocks)).toEqual(['hero-book']);
    expect(duplicateTrackingIds(starterBlocks('ru'))).toEqual([]);
  });

  it('addresses: latin slug, not a page of the site', () => {
    const meta = (slug: string) => landingMetaSchema.safeParse({ title: 'Тест', slug });
    expect(meta('podcast-shymkent').success).toBe(true);
    expect(meta('Podcast-Shymkent').success).toBe(true); // lower-cased
    for (const slug of ['admin', 'book', 'api', 'kk', 'lp-preview', 'подкаст', 'a', '-x']) expect(meta(slug).success, slug).toBe(false);
    expect(landingPath('promo', 'kk')).toBe('/kk/promo');
    expect(landingPath('promo', 'ru')).toBe('/promo');
  });
});

describe('Marketer role', () => {
  it('manages analytics, codes and landings — nothing else', () => {
    expect(hasPermission('MARKETER', 'marketing:manage')).toBe(true);
    expect(hasPermission('MARKETER', 'analytics:view')).toBe(true);
    expect(hasPermission('MARKETER', 'analytics:manage')).toBe(true);
    for (const p of ['bookings:view', 'clients:view', 'payments:view', 'settings:view', 'users:manage', 'leads:view', 'dashboard:view'] as const) {
      expect(hasPermission('MARKETER', p as Parameters<typeof hasPermission>[1]), p).toBe(false);
    }
    expect(hasPermission('ANALYST', 'marketing:manage')).toBe(false);
    expect(hasPermission('OWNER', 'marketing:manage')).toBe(true);
  });
});

describe('empty blocks', () => {
  it('starter FAQ / gallery without content are hidden on the site; filled ones are shown', async () => {
    const { isEmptyBlock } = await import('@/lib/landing/blocks');
    expect(isEmptyBlock(defaultBlock('faq'))).toBe(true);
    expect(isEmptyBlock(defaultBlock('gallery'))).toBe(true);
    expect(isEmptyBlock({ ...defaultBlock('faq'), items: [{ q: 'Где?', a: 'В Шымкенте' }] } as never)).toBe(false);
    expect(isEmptyBlock(defaultBlock('hero'))).toBe(false);
    expect(isEmptyBlock(defaultBlock('packages'))).toBe(false); // catalogue tariffs
    expect(isEmptyBlock(defaultBlock('form'))).toBe(false);
  });
});
