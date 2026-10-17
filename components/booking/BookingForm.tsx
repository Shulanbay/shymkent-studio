'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatPrice, useCatalog } from '@/components/CatalogContext';
import { useLanguage } from '@/components/LanguageContext';
import { useCancellationPolicy } from '@/components/PolicyContext';
import { formatDayLabel, formatTimeRange } from '@/lib/booking-dates';
import { createAvailabilityLoader } from '@/lib/booking/availability-client';
import { formatKzPhone, normalizeKzPhone } from '@/lib/phone';
import { policyTexts } from '@/lib/policy';
import { computeBookingPrice, durationOptions } from '@/lib/pricing';
import { normalizeServiceSlug } from '@/lib/services';
import { addDays, todayInStudio } from '@/lib/time';
import { getTranslation } from '@/lib/translations';
import { BookingProgress } from './BookingProgress';
import { BookingSuccess } from './BookingSuccess';
import { BookingSummary, MobileSummaryLine, type SummaryData } from './BookingSummary';
import { type ContactErrors, ContactStep, type ContactValues } from './ContactStep';
import { RoomStep } from './RoomStep';
import { ScheduleStep } from './ScheduleStep';
import { ServiceStep } from './ServiceStep';

// Online booking request in four steps: tariff → room and participants →
// date and time → contacts and review. All choices live in this component, so
// going back never loses anything; the steps only render and report changes.
// Free time and the price are always decided by the server (lib/availability,
// lib/pricing); this form only shows what the server offers.

const TOTAL_STEPS = 4;
const SUCCESS = TOTAL_STEPS + 1;
const SLOT_ERROR_CODES = new Set(['SLOT_TAKEN', 'PAST', 'TOO_SOON', 'TOO_FAR', 'CLOSED', 'OUTSIDE_HOURS', 'OFF_GRID', 'INVALID_DATE']);

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16));
}

export function BookingForm() {
  const { language } = useLanguage();
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let text: string = getTranslation(language, key);
      for (const [k, v] of Object.entries(vars ?? {})) text = text.replace(`{${k}}`, String(v));
      return text;
    },
    [language],
  );
  const catalog = useCatalog();
  const policy = useCancellationPolicy();
  const searchParams = useSearchParams();

  const initialService =
    catalog.services.find((s) => s.slug === normalizeServiceSlug(searchParams.get('service')))?.slug ??
    catalog.services.find((s) => s.slug === 'pro')?.slug ??
    catalog.services[0]?.slug ??
    '';
  const initialRoom = catalog.rooms.find((r) => r.slug === searchParams.get('room'))?.slug ?? catalog.rooms[0]?.slug ?? '';

  const [step, setStep] = useState(1);
  const [serviceSlug, setServiceSlug] = useState(initialService);
  const [roomSlug, setRoomSlug] = useState(initialRoom);
  const [participants, setParticipants] = useState(1);
  const [date, setDate] = useState('');
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState('');
  const [contact, setContact] = useState<ContactValues>({ name: '', phone: '', email: '', comment: '', agree: false, honeypot: '' });
  const [attempted, setAttempted] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; slotProblem: boolean } | null>(null);
  const [timeReset, setTimeReset] = useState(false);
  const [result, setResult] = useState<{ number: string } | null>(null);
  const [today, setToday] = useState('');
  const idempotencyKey = useRef('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const loader = useMemo(() => createAvailabilityLoader(), []);

  const service = catalog.services.find((s) => s.slug === serviceSlug);
  const room = catalog.rooms.find((r) => r.slug === roomSlug);
  const durations = useMemo(() => (service ? durationOptions(service) : []), [service]);
  const price = service && duration ? computeBookingPrice(service, duration) : null;
  const normalizedPhone = normalizeKzPhone(contact.phone);

  // "Today" is the studio's day (Asia/Almaty), not the device's.
  useEffect(() => {
    setToday(todayInStudio());
    idempotencyKey.current = newKey();
  }, []);
  useEffect(() => () => loader.abort(), [loader]);

  // Keep dependent fields valid when the tariff or room changes.
  useEffect(() => {
    if (service && !durations.includes(duration)) setDuration(service.defaultDuration);
  }, [service, durations, duration]);
  useEffect(() => {
    if (room && participants > room.capacity) setParticipants(room.capacity);
  }, [room, participants]);

  // A change of tariff, room or duration invalidates the chosen time (the day stays).
  const firstRun = useRef(true);
  const timeRef = useRef(time);
  timeRef.current = time;
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (timeRef.current) {
      setTimeReset(true);
      setTime('');
    }
  }, [serviceSlug, roomSlug, duration]);

  useEffect(() => {
    if (step > 1) headingRef.current?.focus();
  }, [step]);

  // Warn before leaving with a half-filled request.
  const dirty = !result && (step > 1 || Boolean(contact.name || contact.phone));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const errors: ContactErrors = {
    ...(contact.name.trim().length < 2 ? { name: t('booking.errName') } : {}),
    ...(!normalizedPhone ? { phone: t('booking.errPhone') } : {}),
    ...(contact.email && !/.+@.+\..+/.test(contact.email) ? { email: t('booking.errEmail') } : {}),
    ...(!contact.agree ? { agree: t('booking.errAgree') } : {}),
  };
  const contactsValid = Object.keys(errors).length === 0;

  async function submit() {
    if (submitting) return;
    if (!contactsValid) {
      setAttempted(true);
      const first = (['name', 'phone', 'email'] as const).find((k) => errors[k]);
      if (first) document.getElementById(first)?.focus();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: serviceSlug,
          room: roomSlug,
          date,
          time,
          duration,
          participants,
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          comment: contact.comment,
          agreeTerms: contact.agree,
          locale: language,
          idempotencyKey: idempotencyKey.current,
          website: contact.honeypot,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { bookingNumber?: string; error?: string; message?: string };
      if (res.ok && data.bookingNumber) {
        setResult({ number: data.bookingNumber });
        setStep(SUCCESS);
        return;
      }
      const slotProblem = res.status === 409 || SLOT_ERROR_CODES.has(data.error ?? '');
      setSubmitError({ message: data.message ?? t('booking.networkError'), slotProblem });
      if (slotProblem) {
        // The time is gone: forget it, re-read availability and return to the schedule.
        setTime('');
        loader.invalidate();
        setRefreshKey(Date.now());
        setStep(3);
      }
    } catch {
      setSubmitError({ message: t('booking.networkError'), slotProblem: false });
    } finally {
      setSubmitting(false);
    }
  }

  const whatsappHref = `https://wa.me/${catalog.contacts.whatsapp}`;

  if (!catalog.live || !service || !room) {
    return (
      <div className="rounded-card border border-border-light bg-white p-8" role="alert">
        <p className="mb-6 text-text-primary">{t('booking.unavailable')}</p>
        <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-primary">
          WhatsApp
        </a>
      </div>
    );
  }

  const serviceName = language === 'kk' ? service.nameKk : service.nameRu;
  const roomName = language === 'kk' ? room.nameKk : room.nameRu;
  const dayLabel = date ? formatDayLabel(date, language) : null;
  const timeRange = time ? formatTimeRange(time, duration) : null;
  const total = price?.ok ? price.total : service.basePrice;
  const phoneLabel = (normalizedPhone ? formatKzPhone(normalizedPhone) : contact.phone).replace(/ /g, ' ');
  const summary: SummaryData = {
    serviceName,
    roomName: step >= 2 ? roomName : null,
    dayLabel: step >= 3 ? dayLabel : null,
    timeRange: step >= 3 ? timeRange : null,
    total,
    policyLine: policyTexts(policy, language).short,
  };
  const whenLabel = dayLabel && timeRange ? `${dayLabel}, ${timeRange} (${t('booking.tzSuffix')})` : '';
  const review: [string, string][] = [
    [t('booking.service'), serviceName],
    [t('booking.room'), roomName],
    [t('booking.dateAndTime'), whenLabel],
    [t('booking.duration'), `${duration} ${t('booking.minutes')}`],
    [t('booking.participants'), String(participants)],
  ];

  const titles = ['', t('booking.step1Title'), t('booking.step2Title'), t('booking.step3Title'), t('booking.step4Title')];
  const nextLabels = ['', t('booking.toRoom'), t('booking.toSchedule'), t('booking.toContacts')];
  const goTo = (next: number) => {
    setSubmitError((current) => (current?.slotProblem && next !== 3 ? null : current));
    setStep(next);
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-3 lg:gap-12">
      <div className="lg:col-span-2">
        <div className="rounded-card border border-border-light bg-white p-5 sm:p-8">
          {step === SUCCESS && result ? (
            <BookingSuccess
              number={result.number}
              details={[
                ...review,
                [t('booking.total'), `${formatPrice(total)} ₸`],
                [t('booking.statusLabel'), t('booking.statusRequested')],
              ]}
              phone={phoneLabel}
              whatsappHref={whatsappHref}
              headingRef={headingRef}
              t={t}
            />
          ) : (
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (step < TOTAL_STEPS) goTo(step + 1);
                else void submit();
              }}
            >
              <BookingProgress step={step} total={TOTAL_STEPS} t={t} />
              <h2 ref={headingRef} tabIndex={-1} className="mb-6 text-2xl font-bold text-text-primary focus:outline-none">
                {titles[step]}
              </h2>

              {step === 1 && (
                <ServiceStep
                  services={catalog.services}
                  value={serviceSlug}
                  onChange={(s) => {
                    setServiceSlug(s.slug);
                    // A new tariff starts from its base duration (and base price).
                    setDuration(s.defaultDuration);
                  }}
                  whatsappHref={whatsappHref}
                  language={language}
                  t={t}
                />
              )}
              {step === 2 && (
                <RoomStep
                  rooms={catalog.rooms}
                  value={roomSlug}
                  onChange={setRoomSlug}
                  participants={participants}
                  onParticipants={setParticipants}
                  capacity={room.capacity}
                  language={language}
                  t={t}
                />
              )}
              {step === 3 && (
                <ScheduleStep
                  service={service}
                  roomSlug={roomSlug}
                  contextLine={`${roomName} · ${serviceName.split(' — ')[0]} · ${duration} ${t('booking.minutes')}`}
                  durations={durations}
                  duration={duration}
                  onDuration={setDuration}
                  date={date}
                  onDate={(next) => {
                    if (next !== date) setTime('');
                    setTimeReset(false);
                    setDate(next);
                  }}
                  time={time}
                  onTime={(next) => {
                    setTimeReset(false);
                    setSubmitError(null);
                    setTime(next);
                  }}
                  today={today}
                  maxDate={today ? addDays(today, catalog.maxAdvanceDays) : ''}
                  loader={loader}
                  refreshKey={refreshKey}
                  slotNotice={submitError?.slotProblem ? submitError.message : timeReset && !time ? t('booking.timeReset') : null}
                  whatsappHref={whatsappHref}
                  language={language}
                  t={t}
                />
              )}
              {step === 4 && (
                <>
                  <ContactStep
                    values={contact}
                    onChange={(patch) => setContact((current) => ({ ...current, ...patch }))}
                    errors={attempted ? errors : {}}
                    review={review}
                    totalLabel={`${formatPrice(total)} ₸`}
                    t={t}
                  />
                  {submitError && !submitError.slotProblem && (
                    <p className="mt-6 rounded-card border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800" role="alert">
                      {submitError.message}{' '}
                      <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                        {t('booking.askWhatsapp')}
                      </a>
                    </p>
                  )}
                </>
              )}

              {/* On phones the buttons (with a one-line summary) stay in view while choosing; on the contact step they sit below the fields so the keyboard never covers them. */}
              <div
                className={`mt-8 ${
                  step < TOTAL_STEPS
                    ? 'sticky bottom-0 -mx-5 border-t border-border-light bg-white px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-0 sm:p-0'
                    : ''
                }`}
              >
                <MobileSummaryLine data={summary} />
                <div className="flex gap-3">
                  {step > 1 && (
                    <button type="button" onClick={() => goTo(step - 1)} disabled={submitting} className="btn-secondary shrink-0">
                      {t('booking.back')}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={(step === 3 && !time) || submitting}
                    aria-busy={submitting}
                    className="btn-primary flex-grow disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {step < TOTAL_STEPS ? (step === 3 && !time ? t('booking.pickTimeFirst') : nextLabels[step]) : submitting ? t('booking.submitting') : t('booking.submitRequest')}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      <aside className="lg:col-span-1" aria-label={t('booking.orderSummary')}>
        <BookingSummary data={summary} t={t} />
      </aside>
    </div>
  );
}
