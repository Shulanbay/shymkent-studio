import type { MetadataRoute } from 'next';
import { LOCALES, languageAlternates, localizePath } from '@/lib/i18n';
import { PUBLIC_PATHS, publicSiteUrl } from '@/lib/seo';

// Every public page in Russian and Kazakh; each entry lists both language
// versions (hreflang), so search engines connect them.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicSiteUrl();
  const abs = (path: string) => `${base}${path === '/' ? '' : path}`;
  return PUBLIC_PATHS.flatMap((path) => {
    const languages = Object.fromEntries(Object.entries(languageAlternates(path)).map(([lang, p]) => [lang, abs(p)]));
    return LOCALES.map((locale) => ({
      url: abs(localizePath(path, locale)),
      changeFrequency: path === '/' || path === '/pricing' ? ('weekly' as const) : ('monthly' as const),
      priority: path === '/' ? 1 : path === '/book' || path === '/pricing' ? 0.8 : path.startsWith('/rooms') ? 0.7 : 0.5,
      alternates: { languages },
    }));
  });
}
