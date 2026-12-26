import { afterEach, describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { buildStructuredData } from '@/lib/structured-data';
import { isKnownPublicPath, languageAlternates, localizePath, splitLocale } from '@/lib/i18n';
import { PAGE_DESCRIPTIONS, PAGE_TITLES } from '@/lib/page-titles';
import { FALLBACK_CATALOG } from '@/lib/public-catalog';
import { PUBLIC_PATHS, pageMetadata } from '@/lib/seo';

const originalUrl = process.env.NEXT_PUBLIC_SITE_URL;
afterEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = originalUrl;
});

describe('language URLs', () => {
  it('keeps Russian unprefixed and puts Kazakh under /kk', () => {
    expect(localizePath('/', 'ru')).toBe('/');
    expect(localizePath('/', 'kk')).toBe('/kk');
    expect(localizePath('/pricing', 'kk')).toBe('/kk/pricing');
    expect(localizePath('/book?service=pro', 'kk')).toBe('/kk/book?service=pro');
    expect(localizePath('/#how-it-works', 'kk')).toBe('/kk#how-it-works');
    expect(localizePath('/kk/pricing', 'ru')).toBe('/pricing');
    expect(localizePath('/kk/pricing', 'kk')).toBe('/kk/pricing');
    expect(localizePath('https://wa.me/1', 'kk')).toBe('https://wa.me/1');
  });

  it('splits a path into language and page', () => {
    expect(splitLocale('/kk')).toEqual({ locale: 'kk', path: '/' });
    expect(splitLocale('/kk/rooms/small')).toEqual({ locale: 'kk', path: '/rooms/small' });
    expect(splitLocale('/kkk')).toEqual({ locale: 'ru', path: '/kkk' });
    expect(splitLocale('/pricing')).toEqual({ locale: 'ru', path: '/pricing' });
    expect(splitLocale('/ru')).toEqual({ locale: 'ru', path: '/' });             // internal rewrite of "/"
    expect(splitLocale('/ru/pricing')).toEqual({ locale: 'ru', path: '/pricing' });
    expect(splitLocale('/rules')).toEqual({ locale: 'ru', path: '/rules' });
    expect(localizePath('/ru', 'kk')).toBe('/kk');                                 // was "/kk/ru" (broken link)
    expect(['/', '/rooms', '/rooms/small', '/pricing', '/book', '/pay/clabc123def456ghi789.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'].every(isKnownPublicPath)).toBe(true);
    expect(['/rooms/unknown', '/no-such-page', '/book/x', '/pay/'].some(isKnownPublicPath)).toBe(false);
    expect(languageAlternates('/rooms')).toEqual({ 'ru-KZ': '/rooms', 'kk-KZ': '/kk/rooms', 'x-default': '/rooms' });
  });
});

describe('page metadata', () => {
  it('keeps the home page title and description within search-result limits', () => {
    for (const lang of ['ru', 'kk'] as const) {
      const m = pageMetadata('/', lang, { values: { starter: '20 000', pro: '40 000' } });
      expect(String(m.title).length, `${lang} title`).toBeLessThanOrEqual(60);
      expect(String(m.description).length, `${lang} description`).toBeLessThanOrEqual(160);
      expect(m.openGraph?.images, `${lang} og image`).toBeTruthy();
    }
  });

  it('has a title and a description in both languages for every public page', () => {
    for (const path of PUBLIC_PATHS) {
      for (const lang of ['ru', 'kk'] as const) {
        expect(PAGE_TITLES[path]?.[lang], `${path} ${lang} title`).toBeTruthy();
        expect(PAGE_DESCRIPTIONS[path]?.[lang]?.length, `${path} ${lang} description`).toBeGreaterThan(60);
      }
    }
    const all = PUBLIC_PATHS.flatMap((p) => [PAGE_TITLES[p].ru, PAGE_TITLES[p].kk]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('sets the canonical URL of the language, hreflang of both and the Open Graph locale', () => {
    const kk = pageMetadata('/pricing', 'kk', { values: { starter: '20 000', pro: '40 000', premium: '60 000' } });
    expect(kk.title).toBe('Шымкентте подкаст жазу бағалары | SHYMKENT STUDIO');
    expect(kk.description).toContain('20 000 ₸-дан');
    expect(kk.description).not.toMatch(/\{\w+\}/);
    expect(kk.alternates).toEqual({ canonical: '/kk/pricing', languages: { 'ru-KZ': '/pricing', 'kk-KZ': '/kk/pricing', 'x-default': '/pricing' } });
    expect(kk.openGraph).toMatchObject({ locale: 'kk_KZ', alternateLocale: ['ru_KZ'], url: '/kk/pricing' });
    expect(pageMetadata('/', 'ru').alternates?.canonical).toBe('/');
  });
});

describe('sitemap and robots', () => {
  it('lists every page in both languages with hreflang alternates', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://shymkent.studio';
    const entries = await sitemap();
    expect(entries).toHaveLength(PUBLIC_PATHS.length * 2);
    const kkRooms = entries.find((e) => e.url === 'https://shymkent.studio/kk/rooms');
    expect(kkRooms?.alternates?.languages).toEqual({
      'ru-KZ': 'https://shymkent.studio/rooms',
      'kk-KZ': 'https://shymkent.studio/kk/rooms',
      'x-default': 'https://shymkent.studio/rooms',
    });
    expect(entries.map((e) => e.url)).toContain('https://shymkent.studio');
    expect(entries.map((e) => e.url)).toContain('https://shymkent.studio/kk');
    expect(entries.some((e) => /admin|api|pay/.test(e.url))).toBe(false);
  });

  it('keeps private paths out of search', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://shymkent.studio';
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.disallow).toEqual(expect.arrayContaining(['/admin', '/api/', '/pay/', '/kk/pay/']));
    expect(r.sitemap).toBe('https://shymkent.studio/sitemap.xml');
  });
});

describe('structured data', () => {
  it('describes the studio in the page language, from real data only', () => {
    const kk = buildStructuredData(FALLBACK_CATALOG, 'https://shymkent.studio', 'kk');
    const [studio, website] = kk['@graph'] as Record<string, unknown>[];
    expect(studio.url).toBe('https://shymkent.studio/kk');
    expect(studio.description).toContain('Шымкенттегі подкаст');
    expect(studio.description).not.toMatch(/\{\w+\}/);
    expect((studio.address as { streetAddress: string }).streetAddress).toContain('Сейдолла Байтереков көшесі');
    expect((studio.makesOffer as { url: string }[])[0].url).toMatch(/^https:\/\/shymkent\.studio\/kk\/book\?service=/);
    expect(website.inLanguage).toEqual(['ru-KZ', 'kk-KZ']);
    const ru = buildStructuredData(FALLBACK_CATALOG, 'https://shymkent.studio', 'ru');
    expect((ru['@graph'][0] as { url: string }).url).toBe('https://shymkent.studio');
    expect(JSON.stringify([kk, ru])).not.toMatch(/aggregateRating|"review"/i);
  });
});
