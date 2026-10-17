'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatPrice } from '@/components/CatalogContext';
import { type DayAvailability, type Lang, formatDayLabel, formatTimeRange, listDates, nextFreeDate } from '@/lib/booking-dates';
import { type AvailabilityError, type AvailabilityLoader, type Slot, isAbortError } from '@/lib/booking/availability-client';
import type { PublicService } from '@/lib/catalog-types';
import { computeBookingPrice } from '@/lib/pricing';
import { addDays } from '@/lib/time';
import { CalendarSheet } from './CalendarSheet';
import { DateScroller } from './DateScroller';
import { TimeOptions } from './TimeOptions';
import { TimeSheet } from './TimeSheet';
import type { Translate } from './types';

const RIBBON_DAYS = 14;
/** How far "nearest free day" looks beyond the ribbon (one extra request). */
const SEARCH_DAYS = 42;

interface Props {
  service: PublicService;
  roomSlug: string;
  /** "Большая студия · Pro · 90 минут" */
  contextLine: string;
  durations: number[];
  duration: number;
  onDuration: (minutes: number) => void;
  date: string;
  onDate: (date: string) => void;
  time: string;
  onTime: (time: string) => void;
  today: string;
  maxDate: string;
  loader: AvailabilityLoader;
  /** Changes when availability must be re-read (a slot was just taken). */
  refreshKey: number;
  /** Message from a failed submit ("this time was just taken"). */
  slotNotice: string | null;
  whatsappHref: string;
  language: Lang;
  t: Translate;
}

type DaysState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; days: DayAvailability[] };
type SlotsState = { status: 'idle' } | { status: 'loading' } | { status: 'error'; kind: AvailabilityError['kind'] } | { status: 'ready'; slots: Slot[] };

export function ScheduleStep(props: Props) {
  const { service, roomSlug, duration, date, time, today, maxDate, loader, refreshKey, language, t, onDate, onTime } = props;
  const [days, setDays] = useState<DaysState>({ status: 'loading' });
  const [slots, setSlots] = useState<SlotsState>({ status: 'idle' });
  const [retry, setRetry] = useState(0);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [noFreeDay, setNoFreeDay] = useState(false);
  const forceNext = useRef(false);

  const query = useMemo(() => ({ room: roomSlug, service: service.slug, duration }), [roomSlug, service.slug, duration]);
  const ribbonDates = useMemo(() => (today ? listDates(today, RIBBON_DAYS).filter((d) => d <= maxDate) : []), [today, maxDate]);

  // A taken slot means the cached answers are stale.
  useEffect(() => {
    if (refreshKey) forceNext.current = true;
  }, [refreshKey]);

  // Which of the next days are free (one request for the whole ribbon).
  useEffect(() => {
    if (!today || !query.duration) return;
    let stale = false;
    setDays({ status: 'loading' });
    loader
      .loadDays({ ...query, from: today, days: ribbonDates.length || RIBBON_DAYS }, { force: forceNext.current })
      .then((list) => !stale && setDays({ status: 'ready', days: list }))
      .catch((error: unknown) => !stale && !isAbortError(error) && setDays({ status: 'error' }));
    return () => {
      stale = true;
    };
  }, [loader, query, today, ribbonDates.length, refreshKey, retry]);

  // Free times of the chosen day. A newer choice cancels the request of the previous one.
  useEffect(() => {
    if (!date || !query.duration) return setSlots({ status: 'idle' });
    let stale = false;
    setSlots({ status: 'loading' });
    loader
      .loadSlots({ ...query, date }, { force: forceNext.current })
      .then((list) => {
        if (stale) return;
        forceNext.current = false;
        setSlots({ status: 'ready', slots: list });
      })
      .catch((error: unknown) => {
        if (stale || isAbortError(error)) return;
        setSlots({ status: 'error', kind: (error as AvailabilityError).kind ?? 'server' });
      });
    return () => {
      stale = true;
    };
  }, [loader, query, date, refreshKey, retry]);

  const availability = days.status === 'ready' ? new Map(days.days.map((d) => [d.date, d])) : null;
  const chooseDate = (next: string) => {
    setNoFreeDay(false);
    onDate(next);
  };

  async function findNearestFreeDay() {
    setNoFreeDay(false);
    const fromRibbon = days.status === 'ready' ? nextFreeDate(days.days, date ? addDays(date, 1) : today) : null;
    if (fromRibbon) return chooseDate(fromRibbon);
    setSearching(true);
    try {
      const from = addDays(today, RIBBON_DAYS);
      const more = from <= maxDate ? await loader.loadDays({ ...query, from, days: SEARCH_DAYS }, { channel: 'search' }) : [];
      const found = nextFreeDate(
        more.filter((d) => d.date <= maxDate),
        date && date >= from ? addDays(date, 1) : from,
      );
      if (found) chooseDate(found);
      else setNoFreeDay(true);
    } catch (error) {
      if (!isAbortError(error)) setNoFreeDay(true);
    } finally {
      setSearching(false);
    }
  }

  const dayLabel = date ? formatDayLabel(date, language) : '';
  const hasSlots = slots.status === 'ready' && slots.slots.length > 0;
  const whatsapp = (
    <a href={props.whatsappHref} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-ink underline underline-offset-2">
      {t('booking.askWhatsapp')}
      <span className="sr-only"> {t('common.opensInNewTab')}</span>
    </a>
  );

  return (
    <div className="space-y-7">
      <p className="rounded-xl bg-bg-light px-4 py-3 text-sm font-medium text-text-primary">{props.contextLine}</p>

      {props.durations.length > 1 && (
        <fieldset className="min-w-0">
          <legend className="mb-2 block font-semibold text-text-primary">{t('booking.recordingDuration')}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {props.durations.map((d) => {
              const price = computeBookingPrice(service, d);
              return (
                <label
                  key={d}
                  className={`flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-xl border-2 px-4 py-2 transition focus-within:ring-2 focus-within:ring-brand-strong ${
                    duration === d ? 'border-brand bg-brand-soft' : 'border-border-light hover:border-brand'
                  }`}
                >
                  <input type="radio" name="duration" value={d} checked={duration === d} onChange={() => props.onDuration(d)} className="sr-only" />
                  <span className="font-semibold">
                    {d} {t('booking.minutes')}
                  </span>
                  <span className="text-sm font-semibold text-brand-ink">{price.ok ? `${formatPrice(price.total)} ₸` : ''}</span>
                </label>
              );
            })}
          </div>
          {service.extraStepMinutes && service.extraStepPrice && (
            <p className="mt-2 text-sm text-text-secondary">
              {t('booking.extraStepNote', { minutes: service.extraStepMinutes, price: formatPrice(service.extraStepPrice) })}
            </p>
          )}
        </fieldset>
      )}

      <section aria-labelledby="date-heading">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="date-heading" className="text-base font-semibold tracking-normal text-text-primary">
            {t('booking.recordingDate')}
          </h3>
          <button
            type="button"
            onClick={() => setCalendarOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-brand-ink underline-offset-2 hover:underline"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3M4 11h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z" />
            </svg>
            {t('booking.otherDate')}
          </button>
        </div>
        <DateScroller
          dates={ribbonDates}
          availability={availability}
          loading={days.status === 'loading'}
          selected={date}
          today={today}
          language={language}
          t={t}
          onSelect={chooseDate}
        />
        {days.status === 'error' && (
          <p className="mt-2 text-sm text-text-secondary">
            {t('booking.daysUnknown')}{' '}
            <button type="button" onClick={() => setRetry((n) => n + 1)} className="font-semibold text-brand-ink underline underline-offset-2">
              {t('booking.retry')}
            </button>
          </p>
        )}
        {date && !ribbonDates.includes(date) && <p className="mt-3 text-sm font-semibold text-text-primary">{dayLabel}</p>}
      </section>

      <section aria-labelledby="time-heading">
        <h3 id="time-heading" className="mb-1 text-base font-semibold tracking-normal text-text-primary">
          {t('booking.availableTimes')}
        </h3>
        <p className="mb-3 text-sm text-text-secondary">{t('booking.recordingTime')}</p>

        <div aria-live="polite">
          {props.slotNotice && (
            <p className="mb-3 rounded-card border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800" role="alert">
              {props.slotNotice}
            </p>
          )}
          {!date && <p className="text-text-secondary">{t('booking.chooseDateFirst')}</p>}

          {date && slots.status === 'loading' && (
            <div role="status">
              <span className="sr-only">{t('booking.loadingSlots')}</span>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-hidden="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="skeleton h-12" />
                ))}
              </div>
            </div>
          )}

          {date && slots.status === 'error' && (
            <div className="space-y-3 rounded-card border border-red-200 bg-red-50 p-4" role="alert">
              <p className="text-sm font-semibold text-red-800">{slots.kind === 'offline' ? t('booking.networkError') : t('booking.slotsError')}</p>
              <div className="flex flex-wrap items-center gap-4">
                <button type="button" onClick={() => setRetry((n) => n + 1)} className="btn-secondary !min-h-[44px] !px-4 !py-2 text-sm">
                  {t('booking.retry')}
                </button>
                <span className="text-sm">{whatsapp}</span>
              </div>
            </div>
          )}

          {date && slots.status === 'ready' && !hasSlots && (
            <div className="space-y-3 rounded-card border border-border-light bg-bg-light p-4">
              <p className="font-semibold text-text-primary">{t('booking.noSlots', { date: dayLabel })}</p>
              <div className="flex flex-wrap items-center gap-4">
                <button type="button" onClick={findNearestFreeDay} disabled={searching} className="btn-secondary !min-h-[44px] !px-4 !py-2 text-sm disabled:opacity-60">
                  {searching ? t('booking.searching') : t('booking.nearestFreeDay')}
                </button>
                <span className="text-sm">{whatsapp}</span>
              </div>
              {noFreeDay && <p className="text-sm text-text-secondary">{t('booking.noFreeDays')}</p>}
            </div>
          )}

          {date && hasSlots && slots.status === 'ready' && (
            <>
              {/* Phones: one large button that opens the sheet. */}
              <button
                type="button"
                onClick={() => setTimeOpen(true)}
                aria-haspopup="dialog"
                className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left md:hidden ${
                  time ? 'border-brand bg-brand-soft' : 'border-border-light bg-white'
                }`}
              >
                <span>
                  <span className="block text-xs text-text-secondary">{dayLabel}</span>
                  <span className="block text-lg font-bold text-text-primary">{time ? formatTimeRange(time, duration) : t('booking.pickTime')}</span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-brand-ink">{time ? t('booking.change') : t('booking.freeCount', { n: slots.slots.length })}</span>
              </button>
              {/* Wide screens: the same slots inline. */}
              <div className="hidden md:block">
                <TimeOptions slots={slots.slots} value={time} onChange={onTime} name="time" t={t} />
              </div>
              <TimeSheet open={timeOpen} onClose={() => setTimeOpen(false)} slots={slots.slots} value={time} dayLabel={dayLabel} onConfirm={onTime} t={t} />
            </>
          )}
        </div>

        {date && time && (
          <p className="mt-4 rounded-xl border border-brand/30 bg-brand-soft px-4 py-3 text-sm font-semibold text-text-primary" data-testid="chosen-slot">
            {dayLabel}, {formatTimeRange(time, duration)} · {t('booking.tzSuffix')}
          </p>
        )}
      </section>

      <CalendarSheet
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        selected={date}
        today={today}
        maxDate={maxDate}
        query={query}
        loader={loader}
        language={language}
        t={t}
        onSelect={chooseDate}
      />
    </div>
  );
}
