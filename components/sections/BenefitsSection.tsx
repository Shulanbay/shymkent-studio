'use client';

import { useLanguage } from '@/components/LanguageContext';

const ITEMS = [1, 2, 3, 4, 5, 6] as const;

/** What the client gets. The equipment is named only as proof of each benefit. */
export function BenefitsSection() {
  const { t } = useLanguage();
  return (
    <section data-analytics-section="benefits" className="bg-white py-20 md:py-28" aria-labelledby="benefits-title">
      <div className="container-max">
        <div className="mb-12 text-center md:mb-14">
          <h2 id="benefits-title" className="mb-4 text-text-primary">
            {t('benefits.title')}
          </h2>
          <p className="text-lg text-text-secondary">{t('benefits.subtitle')}</p>
        </div>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 md:gap-6">
          {ITEMS.map((n) => (
            <li key={n} className="flex gap-4 rounded-2xl border border-border-light bg-bg-light p-6">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-on-brand" aria-hidden="true">
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                    clipRule="evenodd"
                  />
                </svg>
              </span>
              <div>
                <h3 className="mb-1 text-lg font-bold tracking-normal text-text-primary">{t(`benefits.b${n}Title`)}</h3>
                <p className="text-text-secondary">{t(`benefits.b${n}Text`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
