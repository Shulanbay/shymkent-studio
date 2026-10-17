// schema.org structured data of the studio. Pure module (used by the site and tests).

import type { PublicCatalog } from '@/lib/catalog-types';
import { addressFor } from '@/lib/contacts';
import { type Locale, localizePath } from '@/lib/i18n';
import { PAGE_DESCRIPTIONS } from '@/lib/page-titles';

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CITY: Record<Locale, string> = { ru: 'Шымкент', kk: 'Шымкент' };

/**
 * schema.org data of the studio in the page's language, built only from real
 * data (catalog, contacts, working hours). No ratings, reviews or invented facts.
 */
export function buildStructuredData(catalog: PublicCatalog, siteUrl: string, locale: Locale = 'ru') {
  const c = catalog.contacts;
  const prices = catalog.services.map((s) => s.basePrice);
  const home = `${siteUrl}${localizePath('/', locale) === '/' ? '' : localizePath('/', locale)}`;
  const street = addressFor({ city: '', address: c.address, addressKk: c.addressKk }, locale);
  const price = (slug: string) => (catalog.services.find((s) => s.slug === slug)?.basePrice ?? 0).toLocaleString('ru-RU').replace(/\s/g, ' ');
  const description = (PAGE_DESCRIPTIONS['/'][locale] ?? '').replace(/\{(\w+)\}/g, (_, slug: string) => price(slug));
  const studio = {
    '@type': ['ProfessionalService', 'LocalBusiness'],
    '@id': `${siteUrl}/#studio`,
    name: c.studioName,
    description,
    url: home,
    telephone: c.phone,
    email: c.email,
    ...(c.mapUrl ? { hasMap: c.mapUrl } : {}),
    image: `${siteUrl}/opengraph-image.jpg`,
    logo: `${siteUrl}/icon.svg`,
    areaServed: { '@type': 'City', name: c.city || CITY[locale] },
    address: {
      '@type': 'PostalAddress',
      ...(street ? { streetAddress: street } : {}),
      addressLocality: c.city || CITY[locale],
      addressCountry: 'KZ',
    },
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: c.phone,
      email: c.email,
      contactType: 'customer service',
      availableLanguage: ['ru', 'kk'],
    },
    ...(c.instagram ? { sameAs: [`https://instagram.com/${c.instagram}`] } : {}),
    ...(prices.length ? { priceRange: `${Math.min(...prices)}–${Math.max(...prices)} KZT` } : {}),
    currenciesAccepted: 'KZT',
    paymentAccepted: 'Kaspi, Visa, Mastercard, bank transfer',
    openingHoursSpecification: catalog.openingHours.map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `https://schema.org/${DAYS[h.day]}`,
      opens: h.opens,
      closes: h.closes,
    })),
    makesOffer: catalog.services.map((s) => ({
      '@type': 'Offer',
      name: locale === 'kk' ? s.nameKk : s.nameRu,
      description: locale === 'kk' ? s.descriptionKk : s.descriptionRu,
      price: s.basePrice,
      priceCurrency: 'KZT',
      url: `${siteUrl}${localizePath(`/book?service=${s.slug}`, locale)}`,
    })),
  };
  const website = {
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    url: siteUrl,
    name: c.studioName,
    inLanguage: ['ru-KZ', 'kk-KZ'],
    publisher: { '@id': `${siteUrl}/#studio` },
  };
  return { '@context': 'https://schema.org', '@graph': [studio, website] };
}

