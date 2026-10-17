import type { PublicCatalog } from '@/lib/catalog-types';
import type { Locale } from '@/lib/i18n';
import { buildStructuredData } from '@/lib/structured-data';

/** "<" is escaped so user-editable text can never close the script element. */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export function StructuredData({ catalog, siteUrl, locale }: { catalog: PublicCatalog; siteUrl: string; locale: Locale }) {
  return <JsonLd data={buildStructuredData(catalog, siteUrl, locale)} />;
}
