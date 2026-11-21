'use client';

import { LocaleLink } from '@/components/LocaleLink';
import { useCatalog } from '@/components/CatalogContext';
import { useLanguage } from '@/components/LanguageContext';
import { phoneHref } from '@/lib/contacts';

/** Last block of the home page: one clear action, with the phone and WhatsApp next to it. */
export function FinalCtaSection() {
  const { t } = useLanguage();
  const { contacts } = useCatalog();
  return (
    <section data-analytics-section="final_cta" className="bg-bg-light py-16 md:py-24" aria-labelledby="final-cta-title">
      <div className="container-max text-center">
        <h2 id="final-cta-title" className="mb-4 text-text-primary">
          {t('finalCta.title')}
        </h2>
        <p className="mx-auto mb-8 max-w-xl text-lg text-text-secondary">{t('finalCta.text')}</p>
        <div className="flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <LocaleLink href="/book" className="btn-primary">
            {t('hero.bookStudio')}
          </LocaleLink>
          <a href={`https://wa.me/${contacts.whatsapp}`} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            {t('tourPage.whatsapp')}
            <span className="sr-only"> {t('common.opensInNewTab')}</span>
          </a>
          <a href={phoneHref(contacts.phone)} className="btn-secondary whitespace-nowrap">
            {t('header.callUs')} {contacts.phone}
          </a>
        </div>
      </div>
    </section>
  );
}
