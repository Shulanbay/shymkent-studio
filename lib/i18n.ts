// Locales of the public site. Pure module.
//
// Russian is the default and keeps the unprefixed URLs (/pricing); Kazakh
// lives under /kk (/kk/pricing). Both are rendered on the server, so search
// engines index each language on its own URL; hreflang links tie them together.

export const LOCALES = ['ru', 'kk'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ru';
/** Cookie that remembers the visitor's explicit language choice. */
export const LOCALE_COOKIE = 'lang';
/** hreflang values (language + region). */
export const HREFLANG: Record<Locale, string> = { ru: 'ru-KZ', kk: 'kk-KZ' };
export const OG_LOCALE: Record<Locale, string> = { ru: 'ru_KZ', kk: 'kk_KZ' };

export function isLocale(value: unknown): value is Locale {
  return value === 'ru' || value === 'kk';
}

/** "/pricing" in Kazakh → "/kk/pricing"; "/" → "/kk". Query strings and hashes are kept. */
export function localizePath(path: string, locale: Locale): string {
  if (!path.startsWith('/')) return path;
  const { path: bare } = splitLocale(path);
  if (locale === DEFAULT_LOCALE) return bare;
  if (bare === '/') return '/kk';
  if (bare.startsWith('/?') || bare.startsWith('/#')) return `/kk${bare.slice(1)}`;
  return `/kk${bare}`;
}

/** "/kk/rooms/small" → { locale: "kk", path: "/rooms/small" }; "/pricing" → { locale: "ru", path: "/pricing" }. */
export function splitLocale(pathname: string): { locale: Locale; path: string } {
  const m = /^\/kk(?=$|[/?#])(.*)$/.exec(pathname);
  if (m) return { locale: 'kk', path: m[1] ? (m[1].startsWith('/') ? m[1] : `/${m[1]}`) : '/' };
  // "/ru/..." is the internal rewrite of Russian pages (usePathname returns it during server rendering).
  // Without this the language switcher rendered href="/kk/ru" for the home page.
  const r = /^\/ru(?=$|[/?#])(.*)$/.exec(pathname);
  if (r) return { locale: DEFAULT_LOCALE, path: r[1] ? (r[1].startsWith('/') ? r[1] : `/${r[1]}`) : '/' };
  return { locale: DEFAULT_LOCALE, path: pathname || '/' };
}

/** hreflang alternates of a page, for <link rel="alternate"> and the sitemap. */
export function languageAlternates(path: string): Record<string, string> {
  return {
    [HREFLANG.ru]: localizePath(path, 'ru'),
    [HREFLANG.kk]: localizePath(path, 'kk'),
    'x-default': localizePath(path, 'ru'),
  };
}

/** Route params of app/[lang]: the locale, or "ru" for anything unexpected (unknown values never reach a page). */
export async function localeOf(params: Promise<{ lang: string }>): Promise<Locale> {
  const { lang } = await params;
  return isLocale(lang) ? lang : DEFAULT_LOCALE;
}

const ROOMS = ['small', 'large', 'lounge'];
const PAGES = new Set(['/', '/rooms', '/pricing', '/book', '/studio-tour', '/contacts', '/terms', '/privacy', ...ROOMS.map((r) => `/rooms/${r}`)]);
/** Internal page rendered (with status 404) for unknown public addresses. */
export const NOT_FOUND_PAGE = '/page-not-found';

/** Is this (language-less) path a page of the public site? Payment links are pages too. */
export function isKnownPublicPath(path: string): boolean {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return PAGES.has(clean) || /^\/pay\/[A-Za-z0-9._-]{10,120}$/.test(clean) || /^\/lp-preview\/[a-z0-9]{10,40}$/.test(clean);
}
