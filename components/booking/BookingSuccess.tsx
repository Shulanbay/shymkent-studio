import { LocaleLink } from '@/components/LocaleLink';
import type { RefObject } from 'react';
import type { Translate } from './types';

interface Props {
  number: string;
  /** Rows of the saved request: [label, value]. */
  details: [string, string][];
  phone: string;
  whatsappHref: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  t: Translate;
}

/** After sending: the number, what was requested, the status and what happens next. */
export function BookingSuccess({ number, details, phone, whatsappHref, headingRef, t }: Props) {
  return (
    <div className="py-4 text-center sm:py-8" role="status">
      <svg className="mx-auto mb-5 h-14 w-14 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
      </svg>
      <h2 ref={headingRef} tabIndex={-1} className="mb-3 text-3xl font-bold text-text-primary focus:outline-none">
        {t('booking.successTitle')}
      </h2>
      <p className="mb-1 text-text-secondary">{t('booking.successNumber')}</p>
      <p className="mb-5 text-3xl font-bold tracking-wide text-brand-strong">{number}</p>
      <p className="mx-auto mb-6 max-w-md text-text-secondary">{t('booking.successText', { phone })}</p>

      <dl className="mb-6 space-y-2 rounded-card border border-border-light bg-bg-light p-5 text-left text-sm">
        {details.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-text-secondary">{label}</dt>
            <dd className="text-right font-semibold text-text-primary">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mb-8 rounded-card border border-border-light p-5 text-left">
        <h3 className="mb-3 text-base font-semibold tracking-normal text-text-primary">{t('booking.nextTitle')}</h3>
        <ol className="space-y-2 text-sm text-text-secondary">
          {(['booking.how2', 'booking.how3', 'booking.how4'] as const).map((key, i) => (
            <li key={key} className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-[11px] font-bold text-on-brand" aria-hidden="true">
                {i + 1}
              </span>
              <span>{t(key)}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-primary">
          {t('tourPage.whatsapp')}
          <span className="sr-only"> {t('common.opensInNewTab')}</span>
        </a>
        <LocaleLink href="/" className="btn-secondary">
          {t('booking.backHome')}
        </LocaleLink>
      </div>
    </div>
  );
}
