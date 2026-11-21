import type { Metadata, Viewport } from 'next';
import '../globals.css';
import { onest } from '../fonts';
import { SiteShell } from '@/components/site/SiteShell';
import { consentBootstrapScript } from '@/lib/analytics/consent';
import { LOCALES, isLocale, localeOf } from '@/lib/i18n';
import { SITE_NAME } from '@/lib/page-titles';
import { pageMetadata, publicSiteUrl } from '@/lib/seo';

// Root layout of the public site, one per language: Russian at /, Kazakh at
// /kk (middleware.ts maps the unprefixed URLs to [lang]=ru). Pages are
// pre-rendered for both languages and re-generated periodically so that
// settings changed in the CRM (prices, contacts, policy) reach the site; CRM
// actions also revalidate them immediately.
export const revalidate = 300;

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const locale = await localeOf(props.params);
  // Defaults for every page; each page sets its own canonical URL and hreflang alternates.
  const { alternates: _alternates, ...defaults } = pageMetadata('/', locale);
  void _alternates;
  return {
    ...defaults,
    metadataBase: new URL(publicSiteUrl()),
    applicationName: SITE_NAME,
    twitter: { card: 'summary_large_image' },
    robots: { index: true, follow: true },
    formatDetection: { telephone: false },
    // Search Console / Yandex Webmaster ownership (set in the environment once the owner registers).
    verification: {
      ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
      ...(process.env.YANDEX_VERIFICATION ? { yandex: process.env.YANDEX_VERIFICATION } : {}),
    },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#000000',
};

export default async function SiteLayout(props: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await props.params;
  // Only "ru" (rewritten by the middleware) and "kk" reach this layout.
  const locale = isLocale(lang) ? lang : 'ru';
  return (
    <html lang={locale} className={onest.variable}>
      <body className="antialiased">
        {/* Consent Mode v2 defaults: must run before any Google tag (they load only from the analytics layer). */}
        <script dangerouslySetInnerHTML={{ __html: consentBootstrapScript() }} />
        <SiteShell locale={locale}>{props.children}</SiteShell>
      </body>
    </html>
  );
}
