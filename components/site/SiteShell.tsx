import { AnalyticsProvider } from '@/components/analytics/AnalyticsProvider';
import { CatalogProvider } from '@/components/CatalogContext';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { LanguageProvider } from '@/components/LanguageContext';
import { PolicyProvider } from '@/components/PolicyContext';
import { StructuredData } from '@/components/StructuredData';
import { getPublicCatalog } from '@/lib/public-catalog';
import { getPublicCancellationPolicy } from '@/lib/public-settings';
import type { Locale } from '@/lib/i18n';
import { publicSiteUrl } from '@/lib/seo';
import { getPublicTracking } from '@/lib/marketing/tracking-store';

/** Header, footer and data providers of the public site in one language. */
export async function SiteShell({ children, locale }: { children: React.ReactNode; locale: Locale }) {
  const [policy, catalog, tracking] = await Promise.all([getPublicCancellationPolicy(), getPublicCatalog(), getPublicTracking()]);
  return (
    <LanguageProvider language={locale}>
      <PolicyProvider policy={policy}>
        <CatalogProvider catalog={catalog}>
          <StructuredData catalog={catalog} siteUrl={publicSiteUrl()} locale={locale} />
          <Header />
          <main id="main" tabIndex={-1} className="pt-[var(--header-height)] outline-none">
            {children}
          </main>
          <Footer />
          <AnalyticsProvider config={tracking.config} snippets={tracking.snippets} locale={locale} />
        </CatalogProvider>
      </PolicyProvider>
    </LanguageProvider>
  );
}
