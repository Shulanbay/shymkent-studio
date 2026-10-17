'use client';

import { formatPrice } from '@/components/CatalogContext';
import type { PublicService } from '@/lib/catalog-types';
import type { Lang, Translate } from './types';

export const optionClass = (selected: boolean) =>
  `flex items-center gap-4 p-4 border-2 rounded-card cursor-pointer focus-within:ring-2 focus-within:ring-brand-strong transition ${
    selected ? 'border-brand bg-brand-soft' : 'border-border-light hover:border-brand'
  }`;

interface Props {
  services: PublicService[];
  value: string;
  onChange: (service: PublicService) => void;
  whatsappHref: string;
  language: Lang;
  t: Translate;
}

/** Step 1: the tariff, with what the client gets and the price. */
export function ServiceStep({ services, value, onChange, whatsappHref, language, t }: Props) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{t('booking.step1Title')}</legend>
      <div className="space-y-3">
        {services.map((s) => (
          <label key={s.slug} className={optionClass(value === s.slug)}>
            <input type="radio" name="service" value={s.slug} checked={value === s.slug} onChange={() => onChange(s)} className="h-5 w-5 shrink-0 accent-brand-strong" />
            <span className="min-w-0 flex-grow break-words [overflow-wrap:anywhere]">
              <span className="block font-semibold text-text-primary">{language === 'kk' ? s.nameKk : s.nameRu}</span>
              <span className="block text-sm text-text-secondary">{language === 'kk' ? s.descriptionKk : s.descriptionRu}</span>
            </span>
            <span className="whitespace-nowrap text-lg font-bold text-brand-ink">{formatPrice(s.basePrice)} ₸</span>
          </label>
        ))}
      </div>
      <p className="mt-4 text-sm text-text-secondary">
        {t('booking.unsureTariff')}{' '}
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-ink underline underline-offset-2">
          {t('booking.askWhatsapp')}
          <span className="sr-only"> {t('common.opensInNewTab')}</span>
        </a>
      </p>
    </fieldset>
  );
}
