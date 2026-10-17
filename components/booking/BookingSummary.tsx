import { formatPrice } from '@/components/CatalogContext';
import type { Translate } from './types';

export interface SummaryData {
  serviceName: string;
  roomName: string | null;
  /** "6 октября, вторник" */
  dayLabel: string | null;
  /** "15:30–17:00" */
  timeRange: string | null;
  total: number;
  policyLine: string;
}

/** Side panel (desktop): what is being booked, the price and how booking works. */
export function BookingSummary({ data, t }: { data: SummaryData; t: Translate }) {
  return (
    <div className="rounded-card border border-border-light bg-white p-6 lg:sticky lg:top-[calc(var(--header-height)+1.5rem)]">
      <h2 className="mb-4 text-lg font-bold tracking-normal text-text-primary">{t('booking.orderSummary')}</h2>
      <dl className="mb-6 space-y-4 border-b border-border-light pb-6">
        <div>
          <dt className="text-sm text-text-secondary">{t('booking.service')}</dt>
          <dd className="font-semibold text-text-primary">{data.serviceName}</dd>
        </div>
        {data.roomName && (
          <div>
            <dt className="text-sm text-text-secondary">{t('booking.room')}</dt>
            <dd className="font-semibold text-text-primary">{data.roomName}</dd>
          </div>
        )}
        {data.dayLabel && (
          <div>
            <dt className="text-sm text-text-secondary">{t('booking.dateAndTime')}</dt>
            <dd className="font-semibold text-text-primary">
              {data.dayLabel}
              {data.timeRange ? `, ${data.timeRange}` : ''}
            </dd>
            {data.timeRange && <dd className="text-xs text-text-secondary">{t('booking.tzSuffix')}</dd>}
          </div>
        )}
      </dl>
      <p className="mb-2 text-sm text-text-secondary">{t('booking.cost')}</p>
      <p className="text-3xl font-bold text-brand-strong">{formatPrice(data.total)} ₸</p>
      <div className="mt-6 rounded-card bg-bg-light p-4 text-sm text-text-secondary">
        <h3 className="mb-3 text-sm font-semibold tracking-normal text-text-primary">{t('booking.howTitle')}</h3>
        <ol className="mb-3 space-y-2">
          {(['booking.how1', 'booking.how2', 'booking.how3', 'booking.how4'] as const).map((key, i) => (
            <li key={key} className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-[11px] font-bold text-on-brand" aria-hidden="true">
                {i + 1}
              </span>
              <span>{t(key)}</span>
            </li>
          ))}
        </ol>
        <p>{data.policyLine}</p>
      </div>
    </div>
  );
}

/** One-line summary above the step buttons on phones (the side panel is below the form there). */
export function MobileSummaryLine({ data }: { data: SummaryData }) {
  const when = data.dayLabel ? `${data.dayLabel.split(',')[0]}${data.timeRange ? `, ${data.timeRange.split('–')[0]}` : ''}` : null;
  return (
    <p className="mb-3 flex items-baseline justify-between gap-3 text-sm lg:hidden" data-testid="mobile-summary">
      <span className="min-w-0 truncate text-text-secondary">{[data.serviceName.split(' — ')[0], when].filter(Boolean).join(' · ')}</span>
      <span className="shrink-0 font-bold text-text-primary">{formatPrice(data.total)} ₸</span>
    </p>
  );
}
