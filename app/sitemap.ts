import type { MetadataRoute } from 'next';
import { LOCALES, languageAlternates, localizePath } from '@/lib/i18n';
import { indexableLandings } from '@/lib/landing/store';
import { PUBLIC_PATHS, publicSiteUrl } from '@/lib/seo';

export const revalidate = 3600;

// Every public page in Russian and Kazakh; each entry lists both language
// versions (hreflang), so search engines connect them. Landing pages from the
// CRM are listed only when marked "show in search".
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = publicSiteUrl();
  const abs = (path: string) => `${base}${path === '/' ? '' : path}`;
  const pages = PUBLIC_PATHS.flatMap((path) => {
    const languages = Object.fromEntries(Object.entries(languageAlternates(path)).map(([lang, p]) => [lang, abs(p)]));
    return LOCALES.map((locale) => ({
      url: abs(localizePath(path, locale)),
      changeFrequency: path === '/' || path === '/pricing' ? ('weekly' as const) : ('monthly' as const),
      priority: path === '/' ? 1 : path === '/book' || path === '/pricing' ? 0.8 : path.startsWith('/rooms') ? 0.7 : 0.5,
      alternates: { languages },
    }));
  });
  const landings = (await indexableLandings()).map((l) => ({
    url: abs(`${l.locale === 'kk' ? '/kk' : ''}/${l.slug}`),
    lastModified: l.updatedAt,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));
  return [...pages, ...landings];
}
