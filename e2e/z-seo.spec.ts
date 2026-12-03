import { expect, test } from '@playwright/test';

// Search engines must find every page in Russian and in Kazakh, each language
// on its own URL, rendered on the server (no JavaScript needed), linked with
// hreflang and listed in the sitemap.

const PATHS = ['/', '/rooms', '/rooms/small', '/rooms/large', '/rooms/lounge', '/pricing', '/book', '/studio-tour', '/contacts', '/terms', '/privacy'];
const kk = (path: string) => (path === '/' ? '/kk' : `/kk${path}`);
const BASE = 'http://localhost:3100';

test('every page exists in both languages with its own title, canonical, hreflang and one h1', async ({ request }) => {
  const titles = new Set<string>();
  for (const path of PATHS) {
    for (const [lang, url] of [
      ['ru', path],
      ['kk', kk(path)],
    ] as const) {
      const res = await request.get(url, { maxRedirects: 0 });
      expect(res.status(), url).toBe(200);
      const html = await res.text();
      expect(html, url).toContain(`<html lang="${lang}"`);
      const title = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '';
      expect(title, url).toMatch(/SHYMKENT STUDIO$/);
      expect(titles.has(title), `duplicate title ${title}`).toBe(false);
      titles.add(title);
      expect(html, url).toMatch(/<meta name="description" content="[^"]{60,}"/);
      const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
      expect(canonical, url).toBe(`${BASE}${url === '/' ? '' : url}`);
      for (const [hreflang, target] of [
        ['ru-KZ', path],
        ['kk-KZ', kk(path)],
        ['x-default', path],
      ]) {
        expect(html, `${url} ${hreflang}`).toContain(`hrefLang="${hreflang}" href="${BASE}${target === '/' ? '' : target}"`);
      }
      expect(html.match(/<h1[\s>]/g)?.length, url).toBe(1);
      expect(html, url).toContain(`og:locale" content="${lang === 'kk' ? 'kk_KZ' : 'ru_KZ'}"`);
    }
  }
});

test('Kazakh pages are rendered in Kazakh on the server and link to Kazakh pages', async ({ browser, request }) => {
  const html = await (await request.get('/kk')).text();
  expect(html).toContain('Шымкенттегі подкаст және бейнестудия');
  // Navigation and buttons of the Kazakh page stay in Kazakh (only the "РУ" switch points to Russian).
  for (const word of ['Забронировать', 'Комнаты', 'Контакты', 'Цены']) expect(html, word).not.toContain(`>${word}<`);
  const internal = [...html.matchAll(/<a [^>]*href="(\/[^"]*)"/g)].map((m) => m[1]).filter((h) => !h.startsWith('/kk') && !h.startsWith('/#'));
  expect(internal.every((h) => /^\/(pricing|rooms|book|studio-tour|contacts|terms|privacy)?$|^\/$/.test(h) || h === '/')).toBe(true);
  expect(internal.length).toBeLessThanOrEqual(1); // the language switch
  // Without JavaScript the booking page is Kazakh too.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/kk/book');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Жазбаны брондау');
  await expect(page.locator('html')).toHaveAttribute('lang', 'kk');
  await context.close();
});

test('one address per page: /ru/... redirects, unknown pages are 404 in both languages', async ({ request }) => {
  const ru = await request.get('/ru/pricing', { maxRedirects: 0 });
  expect(ru.status()).toBe(308);
  expect(ru.headers().location).toMatch(/\/pricing$/);
  for (const url of ['/no-such-page', '/kk/no-such-page', '/kk/rooms/unknown']) expect((await request.get(url)).status(), url).toBe(404);
  const html = await (await request.get('/kk/no-such-page')).text();
  expect(html).toContain('Бет табылмады');
  // Probes for files the site does not have get a plain 404, never a page with 200.
  for (const url of ['/.env', '/.env.local', '/package.json', '/wp-login.php', '/backup.sql', '/kk/config.php', '/favicon.ico']) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(404);
    expect(await res.text(), url).not.toMatch(/DATABASE_URL|AUTH_SECRET|<html/);
  }
  for (const url of ['/robots.txt', '/sitemap.xml', '/icon.svg', '/translations/ru.json']) expect((await request.get(url)).status(), url).toBe(200);
});

test('sitemap lists both languages with hreflang; robots point to it and hide private paths', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap.match(/<url>/g)?.length).toBe(PATHS.length * 2);
  expect(sitemap).toContain(`<loc>${BASE}/kk/rooms/small</loc>`);
  expect(sitemap).toContain(`hreflang="kk-KZ" href="${BASE}/kk/pricing"`);
  expect(sitemap).not.toMatch(/admin|\/api\/|\/pay\//);
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${BASE}/sitemap.xml`);
  expect(robots).toContain('Disallow: /pay/');
  expect(robots).toContain('Disallow: /admin');
});

test('structured data in the page language: studio, FAQ and breadcrumbs, no ratings', async ({ request }) => {
  const blocks = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const kkHome = blocks(await (await request.get('/kk')).text());
  const studio = kkHome.find((b) => b['@graph'])['@graph'][0];
  expect(studio.url).toBe(`${BASE}/kk`);
  expect(studio.description).toContain('Шымкенттегі');
  expect(studio.contactPoint.availableLanguage).toEqual(['ru', 'kk']);
  expect(studio.makesOffer[0].url).toContain('/kk/book?service=');
  const faq = kkHome.find((b) => b['@type'] === 'FAQPage');
  expect(faq.inLanguage).toBe('kk-KZ');
  expect(faq.mainEntity.length).toBeGreaterThan(5);
  expect(JSON.stringify(kkHome)).not.toMatch(/aggregateRating|"review"/i);
  const room = blocks(await (await request.get('/rooms/large')).text()).find((b) => b['@type'] === 'BreadcrumbList');
  expect(room.itemListElement.map((i: { item: string }) => i.item)).toEqual([BASE, `${BASE}/rooms`, `${BASE}/rooms/large`]);
});

test('the language switch keeps the page, remembers the choice and can switch back', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '10.88.0.1' });
  await page.goto('/pricing');
  await page.getByRole('link', { name: 'Қазақша' }).click();
  await expect(page).toHaveURL(/\/kk\/pricing$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Бағалар');
  await page.goto('/contacts');
  await expect(page).toHaveURL(/\/kk\/contacts$/);
  await page.getByRole('link', { name: 'Русский' }).click();
  await expect(page).toHaveURL(/\/contacts$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.goto('/rooms');
  await expect(page).toHaveURL(/\/rooms$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Наши комнаты');
  // Query strings survive the switch (e.g. a pre-selected tariff).
  await page.goto('/book?service=premium');
  await page.getByRole('link', { name: 'Қазақша' }).click();
  await expect(page).toHaveURL(/\/kk\/book\?service=premium$/);
});
