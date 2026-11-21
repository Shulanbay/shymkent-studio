'use client';

import { LocaleLink } from '@/components/LocaleLink';
import { formatPrice, useCatalog } from '@/components/CatalogContext';
import { VideoWave } from '@/components/VideoWave';
import { useLanguage } from '@/components/LanguageContext';

/** First screen: what it is, where, for whom and from what price (facts come from the catalog). */
export function HeroSection() {
  const { t } = useLanguage();
  const { services, rooms, contacts } = useCatalog();
  const fromPrice = services.length ? Math.min(...services.map((s) => s.basePrice)) : null;
  const facts = [
    fromPrice !== null ? t('hero.priceFrom').replace('{price}', formatPrice(fromPrice)) : null,
    rooms.length ? t('hero.roomsCount').replace('{n}', String(rooms.length)) : null,
    t('hero.sources'),
    t('hero.byAppointment'),
  ].filter((fact): fact is string => Boolean(fact));

  return (
    <section data-analytics-section="hero" className="relative overflow-hidden bg-black py-16 md:py-36">
      <div className="pointer-events-none absolute inset-0 z-0">
        <VideoWave />
      </div>

      <div className="container-max relative z-10 flex flex-col items-center text-center">
        {/* The heading names what and where (the search phrase) and what the visitor can do. */}
        <h1 className="mb-6 max-w-4xl leading-tight text-white">
          <span className="mb-6 inline-block rounded-full bg-brand/15 px-4 py-2 text-sm font-semibold tracking-normal text-brand-light">{t('hero.eyebrow')}</span>
          <span className="block">{t('hero.title')}</span>
        </h1>

        <p className="mb-10 max-w-2xl text-lg leading-relaxed text-white/85">{t('hero.description')}</p>

        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:gap-4">
          <LocaleLink href="/book" className="btn-primary text-center">
            {t('hero.bookStudio')}
          </LocaleLink>
          <LocaleLink href="/studio-tour" className="btn-secondary-dark text-center">
            {t('hero.freeTour')}
          </LocaleLink>
        </div>
        <a
          href={`https://wa.me/${contacts.whatsapp}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-white/85 underline underline-offset-4 hover:text-white"
        >
          {t('hero.whatsapp')}
          <span className="sr-only"> {t('common.opensInNewTab')}</span>
        </a>

        <ul className="mt-6 grid w-full max-w-3xl grid-cols-1 gap-x-6 gap-y-2 text-left text-sm text-white/85 sm:grid-cols-2 lg:flex lg:max-w-none lg:flex-wrap lg:justify-center">
          {facts.map((fact) => (
            <li key={fact} className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
              {fact}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
