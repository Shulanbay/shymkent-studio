'use client';

import { useLanguage } from '@/components/LanguageContext';

const ITEMS = ['audience.a1', 'audience.a2', 'audience.a3', 'audience.a4', 'audience.a5'] as const;

/** Who the studio is for — a short strip right under the first screen. */
export function AudienceSection() {
  const { t } = useLanguage();
  return (
    <section data-analytics-section="audience" className="border-b border-border-light bg-bg-light py-10 md:py-12" aria-labelledby="audience-title">
      <div className="container-max">
        <h2 id="audience-title" className="mb-5 text-center text-xl font-bold tracking-normal text-text-primary sm:text-2xl">
          {t('audience.title')}
        </h2>
        <ul className="flex flex-wrap justify-center gap-2 md:gap-3">
          {ITEMS.map((key) => (
            <li key={key} className="rounded-full border border-border-light bg-white px-4 py-2 text-sm font-medium text-text-primary">
              {t(key)}
            </li>
          ))}
        </ul>
        <p className="mx-auto mt-5 max-w-2xl text-center text-text-secondary">{t('audience.note')}</p>
      </div>
    </section>
  );
}
