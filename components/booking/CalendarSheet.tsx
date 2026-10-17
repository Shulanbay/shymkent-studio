'use client';

import { useEffect, useState } from 'react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import {
  type DayAvailability,
  type Lang,
  dateParts,
  daysInMonth,
  firstOfMonth,
  formatDayLabel,
  monthGrid,
  monthTitle,
  shiftMonth,
  weekdayShortNames,
} from '@/lib/booking-dates';
import { type AvailabilityLoader, isAbortError } from '@/lib/booking/availability-client';
import type { Translate } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  selected: string;
  today: string;
  /** Last bookable date. */
  maxDate: string;
  query: { room: string; service: string; duration: number };
  loader: AvailabilityLoader;
  language: Lang;
  t: Translate;
  onSelect: (date: string) => void;
}

type MonthState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; days: Map<string, DayAvailability> };

/**
 * Month calendar in a sheet. Past, closed and fully booked days are disabled
 * up front (one request per month shown), instead of failing after a tap.
 */
export function CalendarSheet({ open, onClose, selected, today, maxDate, query, loader, language, t, onSelect }: Props) {
  const start = dateParts(selected || today);
  const [view, setView] = useState({ year: start.year, month: start.month });
  const [state, setState] = useState<MonthState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    const p = dateParts(selected || today);
    setView({ year: p.year, month: p.month });
  }, [open, selected, today]);

  const first = firstOfMonth(view.year, view.month);
  const last = `${first.slice(0, 8)}${String(daysInMonth(view.year, view.month)).padStart(2, '0')}`;
  const from = first < today ? today : first;
  const to = last > maxDate ? maxDate : last;
  const span = from <= to ? Number(to.slice(8)) - Number(from.slice(8)) + 1 : 0;

  useEffect(() => {
    if (!open) return;
    if (span <= 0) return setState({ status: 'ready', days: new Map() });
    let stale = false;
    setState({ status: 'loading' });
    loader
      .loadDays({ ...query, from, days: span }, { channel: 'calendar' })
      .then((days) => !stale && setState({ status: 'ready', days: new Map(days.map((d) => [d.date, d])) }))
      .catch((error: unknown) => !stale && !isAbortError(error) && setState({ status: 'error' }));
    return () => {
      stale = true;
    };
  }, [open, loader, query.room, query.service, query.duration, from, span, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const todayParts = dateParts(today);
  const maxParts = dateParts(maxDate);
  const canPrev = view.year * 12 + view.month > todayParts.year * 12 + todayParts.month;
  const canNext = view.year * 12 + view.month < maxParts.year * 12 + maxParts.month;
  const navButton = 'flex h-11 w-11 items-center justify-center rounded-full border border-border-light hover:border-brand disabled:opacity-40';

  return (
    <BottomSheet open={open} onClose={onClose} title={t('booking.calendarTitle')} description={t('booking.calendarHint')} closeLabel={t('booking.close')}>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" className={navButton} disabled={!canPrev} onClick={() => setView(shiftMonth(view.year, view.month, -1))} aria-label={t('booking.prevMonth')}>
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <p className="text-lg font-bold" aria-live="polite">
          {monthTitle(view.year, view.month, language)}
        </p>
        <button type="button" className={navButton} disabled={!canNext} onClick={() => setView(shiftMonth(view.year, view.month, 1))} aria-label={t('booking.nextMonth')}>
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold uppercase text-text-secondary" aria-hidden="true">
        {weekdayShortNames(language).map((name) => (
          <span key={name} className="py-1">
            {name}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" aria-busy={state.status === 'loading'}>
        {monthGrid(view.year, view.month)
          .flat()
          .map((date, i) => {
            if (!date) return <span key={`empty-${i}`} />;
            const info = state.status === 'ready' ? state.days.get(date) : undefined;
            const outOfRange = date < today || date > maxDate;
            const free = info?.status === 'free';
            const isSelected = date === selected;
            const reason = outOfRange ? t('booking.dayUnavailable') : info?.status === 'closed' ? t('booking.dayClosed') : info?.status === 'full' ? t('booking.dayFull') : '';
            return (
              <button
                key={date}
                type="button"
                data-calendar-date={date}
                disabled={!free}
                aria-pressed={isSelected}
                aria-label={`${formatDayLabel(date, language)}${reason ? `, ${reason}` : ''}`}
                onClick={() => {
                  onSelect(date);
                  onClose();
                }}
                className={`flex aspect-square min-h-[44px] items-center justify-center rounded-xl text-base font-semibold transition ${
                  isSelected
                    ? 'bg-brand-gradient text-on-brand'
                    : free
                      ? 'bg-brand-soft text-text-primary hover:ring-2 hover:ring-brand'
                      : state.status === 'loading' && !outOfRange
                        ? 'skeleton text-transparent'
                        : 'text-text-secondary opacity-50 line-through decoration-1'
                }`}
              >
                {Number(date.slice(8))}
              </button>
            );
          })}
      </div>

      {state.status === 'error' && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-card border border-red-200 bg-red-50 p-4" role="alert">
          <p className="text-sm text-red-800">{t('booking.slotsError')}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-secondary !min-h-[40px] !px-4 !py-2 text-sm">
            {t('booking.retry')}
          </button>
        </div>
      )}
      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-brand-soft ring-1 ring-brand/40" aria-hidden="true" />
          {t('booking.legendFree')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-border-light" aria-hidden="true" />
          {t('booking.legendBusy')}
        </span>
      </p>
    </BottomSheet>
  );
}
