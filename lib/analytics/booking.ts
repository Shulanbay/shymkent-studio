// Booking funnel analytics: one typed entry point for every booking event.
//
//   BookingForm / PayContent ──trackBookingEvent(name, params)──▶ track() (client.ts)
//        └─ consent, sanitising (no name / phone / e-mail ever passes), de-duplication,
//           GTM dataLayer, GA4, Google Ads, Meta, TikTok, Reddit, Pinterest, X, CRM dashboard.
//
// Components never talk to a pixel. The event names, parameters and the steps
// of the real Shymkent Studio funnel are documented in docs/BOOKING_FUNNEL_ANALYTICS.md.

import { clickIdParams, getConsent, track, type TrackOptions } from './client';
import { purchaseEventId, type EventParams } from './events';

export const STUDIO_NAME = 'Shymkent Studio';

/** Steps of the actual booking funnel (form /book → payment page /pay/[token]). */
export const BOOKING_STEPS = {
  package: 1,
  room: 2,
  date_time: 3,
  customer_details: 4,
  payment: 5,
} as const;
export type BookingStepName = keyof typeof BOOKING_STEPS;
export const STEP_BY_NUMBER: Record<number, BookingStepName> = Object.fromEntries(
  Object.entries(BOOKING_STEPS).map(([name, n]) => [n, name as BookingStepName]),
);

export function stepParams(name: BookingStepName): { step_name: BookingStepName; step_number: number } {
  return { step_name: name, step_number: BOOKING_STEPS[name] };
}

/** What was chosen so far (tariff = package, room). */
export interface BookingItemParams {
  package_id?: string;
  package_name?: string;
  room_id?: string;
  room_name?: string;
}

interface StepParams {
  step_name: BookingStepName;
  step_number: number;
}

interface PaymentParams {
  booking_id: string;
  value: number;
  currency: 'KZT';
}

interface ConfirmedPaymentParams extends PaymentParams {
  transaction_id: string;
}

/** Every booking event and the parameters it must / may carry. */
export interface BookingEventMap {
  booking_started: BookingItemParams & StepParams & { value?: number; currency?: 'KZT' };
  booking_step_viewed: BookingItemParams & StepParams & { booking_id?: string };
  booking_package_selected: BookingItemParams & { package_id: string; value?: number; currency?: 'KZT' };
  booking_room_selected: BookingItemParams & { room_id: string; participants?: number };
  booking_duration_selected: BookingItemParams & { duration: number; value?: number; currency?: 'KZT' };
  booking_date_selected: BookingItemParams & { selected_date: string };
  booking_time_selected: BookingItemParams & { selected_date: string; selected_time: string; duration: number };
  booking_step_back: StepParams & { previous_step_number: number };
  customer_details_completed: BookingItemParams & StepParams & { selected_date: string; selected_time: string; duration: number; value?: number; currency?: 'KZT' };
  booking_request_submitted: BookingItemParams & {
    booking_id: string;
    selected_date: string;
    selected_time: string;
    duration: number;
    participants: number;
    value?: number;
    currency: 'KZT';
  };
  booking_abandoned: StepParams;
  begin_checkout: PaymentParams & StepParams;
  payment_failed: { booking_id: string; failure_reason: 'declined' | 'start_error' };
  payment_cancelled: { booking_id: string; failure_reason: 'returned_without_payment' };
  payment_success: ConfirmedPaymentParams;
  purchase: ConfirmedPaymentParams;
  booking_completed: ConfirmedPaymentParams;
}
export type BookingEventName = keyof BookingEventMap;

/** Events that only make sense with the visitor's ad click ids (with advertising consent). */
const WITH_CLICK_IDS: ReadonlySet<BookingEventName> = new Set(['booking_started', 'booking_request_submitted', 'begin_checkout', 'purchase']);

/** The parameters an event will carry (before sanitising) — pure, for tests. */
export function bookingEventParams<E extends BookingEventName>(name: E, params: BookingEventMap[E], clickIds: Partial<EventParams> = {}): Record<string, unknown> {
  return { studio_name: STUDIO_NAME, ...(WITH_CLICK_IDS.has(name) ? clickIds : {}), ...params };
}

/**
 * Records a booking funnel event. Returns its event_id.
 * Pass `once` to send it a single time per page view / visit (React re-renders, Strict Mode, reloads).
 */
export function trackBookingEvent<E extends BookingEventName>(name: E, params: BookingEventMap[E], opts: TrackOptions = {}): string {
  return track(name, bookingEventParams(name, params, WITH_CLICK_IDS.has(name) ? clickIdParams() : {}), opts);
}

// ─── Purchase de-duplication (reload, back button, re-opened payment link) ───

const PURCHASE_KEY = 'ss_purchase_sent';

// Without consent nothing outlives the visit (sessionStorage); with consent the mark is kept (localStorage).
function store(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? localStorage : sessionStorage;
  } catch {
    return null;
  }
}

function purchaseLog(kind: 'local' | 'session'): string[] {
  try {
    const raw = store(kind)?.getItem(PURCHASE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** True once a purchase for this booking was sent from this browser. */
export function purchaseAlreadySent(bookingNumber: string): boolean {
  return purchaseLog('local').includes(bookingNumber) || purchaseLog('session').includes(bookingNumber);
}

export function markPurchaseSent(bookingNumber: string) {
  const c = getConsent();
  const kind = c?.analytics || c?.advertising ? 'local' : 'session';
  try {
    store(kind)?.setItem(PURCHASE_KEY, JSON.stringify([bookingNumber, ...purchaseLog(kind).filter((n) => n !== bookingNumber)].slice(0, 20)));
  } catch {
    /* storage unavailable: the server copy and the transaction_id still de-duplicate */
  }
}

/**
 * The server has just confirmed (with the bank) that the booking is paid: payment_success, purchase
 * and booking_completed — once per booking in this browser (reload, back button, re-opened link).
 * Returns false when it had already been reported. The purchase shares its event_id with the
 * server copy, and GA4 / Google Ads de-duplicate it by transaction_id (the booking number).
 */
export function reportConfirmedPayment(bookingNumber: string, value: number): boolean {
  if (purchaseAlreadySent(bookingNumber)) return false;
  markPurchaseSent(bookingNumber);
  const p = { booking_id: bookingNumber, transaction_id: bookingNumber, value, currency: 'KZT' as const };
  const once = { once: bookingNumber, scope: 'session' as const };
  trackBookingEvent('payment_success', p, once);
  trackBookingEvent('purchase', p, { ...once, eventId: purchaseEventId(bookingNumber) });
  trackBookingEvent('booking_completed', p, once);
  return true;
}
