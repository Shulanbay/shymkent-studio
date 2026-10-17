'use client';

import { useEffect, useRef } from 'react';
import { type DayAvailability, type Lang, dayCardParts, formatDayLabel } from '@/lib/booking-dates';
import type { Translate } from './types';

interface Props {
  dates: string[];
  /** Availability by date; undefined while unknown (the day stays selectable). */
  availability: Map<string, DayAvailability> | null;
  loading: boolean;
  selected: string;
  today: string;
  language: Lang;
  t: Translate;
  onSelect: (date: string) => void;
}

/**
 * Ribbon of the next days: large cards scrolled with a finger, the arrow
 * buttons or the keyboard (← → move between available days, like radio buttons).
 */
export function DateScroller({ dates, availability, loading, selected, today, language, t, onSelect }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const statusOf = (date: string) => availability?.get(date)?.status;
  const enabled = (date: string) => statusOf(date) === undefined || statusOf(date) === 'free';

  // Keep the chosen day in view (e.g. after "nearest free day").
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-date="${selected}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [selected]);

  const move = (from: string, step: 1 | -1) => {
    const order = dates.filter(enabled);
    const next = order[order.indexOf(from) + step];
    if (!next) return;
    onSelect(next);
    listRef.current?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus();
  };
  const firstEnabled = dates.find(enabled);
  const scrollBy = (direction: 1 | -1) => listRef.current?.scrollBy({ left: direction * 240, behavior: 'smooth' });

  if (loading) {
    return (
      <div className="flex gap-2 overflow-hidden" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="skeleton h-[84px] w-[68px] shrink-0" />
        ))}
      </div>
    );
  }

  return (
    <div className="relative">
      <div
        ref={listRef}
        role="radiogroup"
        aria-label={t('booking.dateGroup')}
        className="date-ribbon -mx-1 flex gap-2 overflow-x-auto px-1 py-1 md:mx-9"
      >
        {dates.map((date) => {
          const card = dayCardParts(date, language);
          const status = statusOf(date);
          const isSelected = date === selected;
          const disabled = !enabled(date);
          const note = date === today ? t('booking.today') : status === 'closed' ? t('booking.dayClosed') : status === 'full' ? t('booking.dayFull') : '';
          return (
            <button
              key={date}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={`${formatDayLabel(date, language)}${note ? `, ${note}` : ''}`}
              data-date={date}
              disabled={disabled}
              tabIndex={isSelected || (!selected && date === firstEnabled) ? 0 : -1}
              onClick={() => onSelect(date)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  move(date, 1);
                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  move(date, -1);
                }
              }}
              className={`flex h-[84px] w-[68px] shrink-0 flex-col items-center justify-center rounded-2xl border-2 text-center transition focus-visible:outline-offset-2 ${
                isSelected
                  ? 'border-transparent bg-brand-gradient text-on-brand shadow-[0_4px_18px_rgba(191,90,20,0.25)]'
                  : disabled
                    ? 'border-border-light bg-bg-light text-text-secondary opacity-60'
                    : 'border-border-light bg-white hover:border-brand'
              }`}
            >
              <span className="text-xs font-medium uppercase">{card.weekday}</span>
              <span className="text-2xl font-bold leading-none">{card.day}</span>
              <span className="mt-0.5 text-[11px] leading-tight">{note || card.month}</span>
            </button>
          );
        })}
      </div>
      {/* Not everyone swipes: the arrows scroll the ribbon on wide screens. */}
      {([-1, 1] as const).map((direction) => (
        <button
          key={direction}
          type="button"
          onClick={() => scrollBy(direction)}
          aria-label={direction === -1 ? t('booking.datesBack') : t('booking.datesForward')}
          className={`absolute top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-border-light bg-white text-text-primary hover:border-brand md:flex ${
            direction === -1 ? 'left-0' : 'right-0'
          }`}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d={direction === -1 ? 'M15 19l-7-7 7-7' : 'M9 5l7 7-7 7'} />
          </svg>
        </button>
      ))}
    </div>
  );
}
