'use client';

import { LocaleLink } from '@/components/LocaleLink';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatPrice, useCatalog } from '@/components/CatalogContext';
import { useLanguage } from '@/components/LanguageContext';
import { useDocumentTitle } from '@/components/useDocumentTitle';
import { reportConfirmedPayment, stepParams, trackBookingEvent } from '@/lib/analytics/booking';
import { formatLongDate } from '@/lib/contacts';
import { getTranslation } from '@/lib/translations';

interface Props {
  token: string;
  returnResult: 'success' | 'failure' | null;
  configured: boolean;
  booking: {
    number: string;
    service: { ru: string; kk: string };
    room: { ru: string; kk: string };
    date: string;
    time: string;
    total: number;
    paid: number;
    cancelled: boolean;
  };
}

type View = 'form' | 'redirecting' | 'checking' | 'paid' | 'processing' | 'failed';

declare global {
  interface Window {
    halyk?: { pay: (params: Record<string, unknown>) => void };
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.halyk) return resolve();
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('script'));
    document.head.appendChild(el);
  });
}

export function PayContent({ token, returnResult, configured, booking }: Props) {
  const { language } = useLanguage();
  const { contacts } = useCatalog();
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let text: string = getTranslation(language, key);
      for (const [k, v] of Object.entries(vars ?? {})) text = text.replace(`{${k}}`, String(v));
      return text;
    },
    [language],
  );
  const [due, setDue] = useState(Math.max(0, booking.total - booking.paid));
  const [paid, setPaid] = useState(booking.paid);
  const [view, setView] = useState<View>(() => (due <= 0 ? 'paid' : returnResult === 'success' ? 'checking' : returnResult === 'failure' ? 'failed' : 'form'));
  const [error, setError] = useState('');
  useDocumentTitle(`${t('pay.title')} | SHYMKENT STUDIO`);

  // ─── Analytics (lib/analytics/booking.ts) ───
  // The page is the funnel's payment step; a purchase is reported only after the server has
  // re-read the payment from the bank (sync below) — never because the page or ?result=success opened.
  const number = booking.number;
  const payable = useRef(!booking.cancelled && booking.total - booking.paid > 0);
  useEffect(() => {
    if (!payable.current) return;
    trackBookingEvent('booking_step_viewed', { ...stepParams('payment'), booking_id: number }, { once: `pay:${number}` });
    // Back from the bank's failure page: cancelled on the payment form, or declined.
    if (returnResult === 'failure') trackBookingEvent('payment_cancelled', { booking_id: number, failure_reason: 'returned_without_payment' }, { once: `cancel:${number}`, scope: 'session' });
  }, [number, returnResult]);

  // Back from the bank: ask the server to re-read the status from ePay (a few tries).
  useEffect(() => {
    if (view !== 'checking') return;
    let cancelled = false;
    (async () => {
      for (let attempt = 0; attempt < 6 && !cancelled; attempt++) {
        try {
          const res = await fetch(`/api/pay/${token}/sync`, { method: 'POST' });
          const data = (await res.json()) as { due?: number; pending?: boolean };
          if (res.ok && typeof data.due === 'number') {
            setDue(data.due);
            setPaid(booking.total - data.due);
            if (data.due <= 0) {
              // Confirmed by the server: it has just checked the payment with ePay.
              reportConfirmedPayment(number, booking.total);
              return setView('paid');
            }
            if (!data.pending) {
              trackBookingEvent('payment_failed', { booking_id: number, failure_reason: 'declined' }, { once: `failed:${number}`, scope: 'session' });
              return setView('failed');
            }
          }
        } catch {
          // network hiccup — try again
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
      if (!cancelled) setView('processing');
    })();
    return () => {
      cancelled = true;
    };
  }, [view, token, booking.total, number]);

  async function pay() {
    setError('');
    setView('redirecting');
    trackBookingEvent('begin_checkout', { ...stepParams('payment'), booking_id: number, value: due, currency: 'KZT' }, { once: `checkout:${number}` });
    try {
      const res = await fetch(`/api/pay/${token}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: language }),
      });
      const data = (await res.json().catch(() => ({}))) as { scriptUrl?: string; paymentObject?: Record<string, unknown>; error?: string };
      if (data.error === 'ALREADY_PAID') return setView('checking');
      if (!res.ok || !data.scriptUrl || !data.paymentObject) throw new Error(data.error ?? 'start');
      await loadScript(data.scriptUrl);
      if (!window.halyk) throw new Error('halyk');
      window.halyk.pay(data.paymentObject);
    } catch {
      trackBookingEvent('payment_failed', { booking_id: number, failure_reason: 'start_error' });
      setError(t('pay.error'));
      setView('form');
    }
  }

  const name = (v: { ru: string; kk: string }) => (language === 'kk' ? v.kk : v.ru);
  const whatsapp = `https://wa.me/${contacts.whatsapp}`;

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-3xl sm:text-4xl mb-2">{t('pay.title')}</h1>
      <p className="text-text-secondary mb-8">{t('pay.order', { number: booking.number })}</p>

      <div className="bg-white rounded-card border border-border-light p-5 sm:p-8">
        <dl className="space-y-3">
          {[
            [t('booking.service'), name(booking.service)],
            [t('booking.room'), name(booking.room)],
            [t('booking.dateAndTime'), `${formatLongDate(booking.date, language)}, ${booking.time}`],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 border-b border-border-light pb-3">
              <dt className="text-text-secondary">{label}</dt>
              <dd className="font-semibold text-text-primary text-right">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-text-secondary mt-3">{t('booking.tzSuffix')}</p>
        <dl className="space-y-3 mt-3 mb-6">
          <div className="flex justify-between gap-4 pt-2">
            <dt className="text-text-secondary">{t('pay.total')}</dt>
            <dd className="font-semibold">{formatPrice(booking.total)} ₸</dd>
          </div>
          {paid > 0 && (
            <div className="flex justify-between gap-4">
              <dt className="text-text-secondary">{t('pay.paid')}</dt>
              <dd className="font-semibold text-green-700">{formatPrice(paid)} ₸</dd>
            </div>
          )}
          <div className="flex justify-between gap-4 pt-2">
            <dt className="text-lg font-semibold text-text-primary">{t('pay.due')}</dt>
            <dd className="text-2xl font-bold text-brand-strong">{formatPrice(due)} ₸</dd>
          </div>
        </dl>

        <div aria-live="polite">
          {view === 'paid' && (
            <div className="p-5 rounded-card bg-green-50 border border-green-200" role="status">
              <p className="font-bold text-green-800 mb-1">{t('pay.paidTitle')}</p>
              <p className="text-sm text-green-800">{t('pay.paidText', { number: booking.number })}</p>
            </div>
          )}
          {view === 'checking' && <p className="text-text-secondary" role="status">{t('pay.checking')}</p>}
          {view === 'processing' && <p className="text-text-secondary" role="status">{t('pay.processing')}</p>}
          {booking.cancelled && view !== 'paid' && <p className="text-text-secondary">{t('pay.cancelled')}</p>}
          {!booking.cancelled && !configured && view !== 'paid' && (
            <div className="space-y-4">
              <p className="text-text-secondary">{t('pay.unavailable')}</p>
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn-primary w-full">
                {t('tourPage.whatsapp')}
              </a>
            </div>
          )}
          {!booking.cancelled && configured && (view === 'form' || view === 'redirecting' || view === 'failed') && (
            <div className="space-y-4">
              {view === 'failed' && (
                <div className="p-4 rounded-card bg-red-50 border border-red-200" role="alert">
                  <p className="font-semibold text-red-800">{t('pay.failedTitle')}</p>
                  <p className="text-sm text-red-800">{t('pay.failedText')}</p>
                </div>
              )}
              {error && (
                <p className="text-sm text-red-700" role="alert">
                  {error}
                </p>
              )}
              <button type="button" onClick={pay} disabled={view === 'redirecting'} aria-busy={view === 'redirecting'} className="btn-primary w-full disabled:opacity-70 disabled:cursor-wait">
                {view === 'redirecting' ? t('pay.redirecting') : view === 'failed' ? t('pay.retry') : t('pay.button', { amount: formatPrice(due) })}
              </button>
              <p className="text-xs text-text-secondary">
                {t('pay.secureNote')} {t('pay.cards')}
              </p>
            </div>
          )}
        </div>
      </div>

      <p className="text-sm text-text-secondary mt-6">
        <LocaleLink href="/terms" className="text-brand-ink underline underline-offset-2">
          {t('footer.terms')}
        </LocaleLink>
        {' · '}
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="text-brand-ink underline underline-offset-2">
          {t('tourPage.whatsapp')}
        </a>
      </p>
    </div>
  );
}
