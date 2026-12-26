import type { Metadata } from 'next';
import { HREFLANG, type Locale, OG_LOCALE, languageAlternates, localizePath } from '@/lib/i18n';
import { PAGE_DESCRIPTIONS, PAGE_TITLES, SITE_NAME } from '@/lib/page-titles';

// Public, indexable pages (without the language prefix). The CRM (/admin),
// APIs and payment links are never listed.
export const PUBLIC_PATHS = ['/', '/rooms', '/rooms/large', '/rooms/small', '/rooms/lounge', '/pricing', '/book', '/studio-tour', '/contacts', '/terms', '/privacy'] as const;

export function publicSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.AUTH_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, key: string) => values[key] ?? m);

/**
 * Metadata of a public page in one language: title, description, canonical
 * URL of this language, hreflang alternates of both languages and Open Graph.
 * A page-level `openGraph` replaces the layout one entirely, so the shared
 * fields are repeated here.
 */
export function pageMetadata(path: string, locale: Locale, opts: { values?: Record<string, string>; images?: { url: string }[] } = {}): Metadata {
  const title = `${PAGE_TITLES[path]?.[locale] ?? SITE_NAME} | ${SITE_NAME}`;
  const description = fill(PAGE_DESCRIPTIONS[path]?.[locale] ?? '', opts.values ?? {});
  const url = localizePath(path, locale);
  return {
    title,
    description,
    alternates: { canonical: url, languages: languageAlternates(path) },
    openGraph: {
      title,
      description,
      url,
      type: 'website',
      locale: OG_LOCALE[locale],
      alternateLocale: [OG_LOCALE[locale === 'ru' ? 'kk' : 'ru']],
      siteName: SITE_NAME,
      // a page-level openGraph drops the app/opengraph-image.jpg file metadata, so name it explicitly
      images: opts.images ?? [{ url: '/opengraph-image.jpg', width: 1200, height: 630, alt: SITE_NAME }],
    },
  };
}

export { HREFLANG };
