import type { MetadataRoute } from 'next';
import { publicSiteUrl } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  const base = publicSiteUrl();
  return {
    // Personal payment links are private (they also carry noindex).
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/admin/', '/api/', '/pay/', '/kk/pay/', '/lp-preview/', '/kk/lp-preview/'] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
