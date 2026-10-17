'use client';

import { LocaleLink } from '@/components/LocaleLink';
import { formatPhoneInput } from '@/lib/phone';
import type { Translate } from './types';

export const fieldClass =
  'w-full px-4 py-3 border border-border-light rounded-card bg-white text-base focus:outline-none focus:ring-2 focus:ring-brand-strong aria-[invalid=true]:border-red-500';

export interface ContactValues {
  name: string;
  phone: string;
  email: string;
  comment: string;
  agree: boolean;
  honeypot: string;
}

export type ContactErrors = Partial<Record<'name' | 'phone' | 'email' | 'agree', string>>;

interface Props {
  values: ContactValues;
  onChange: (patch: Partial<ContactValues>) => void;
  /** Shown only after the visitor tried to send the form. */
  errors: ContactErrors;
  /** Rows of the request being sent: [label, value]. */
  review: [string, string][];
  totalLabel: string;
  t: Translate;
}

/** Step 4: contacts, a compact review of the request and the consent — one screen before sending. */
export function ContactStep({ values, onChange, errors, review, totalLabel, t }: Props) {
  const error = (key: keyof ContactErrors) =>
    errors[key] ? (
      <p id={`${key}-error`} className="mt-1 text-sm font-medium text-red-700">
        {errors[key]}
      </p>
    ) : null;

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor="name" className="mb-2 block font-semibold text-text-primary">
          {t('booking.nameLabel')}
        </label>
        <input
          id="name"
          value={values.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder={t('booking.namePlaceholder')}
          autoComplete="name"
          maxLength={100}
          required
          aria-required="true"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? 'name-error' : undefined}
          className={fieldClass}
        />
        {error('name')}
      </div>
      <div>
        <label htmlFor="phone" className="mb-2 block font-semibold text-text-primary">
          {t('booking.phoneLabel')}
        </label>
        <input
          id="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={values.phone}
          onChange={(e) => onChange({ phone: formatPhoneInput(e.target.value) })}
          placeholder={t('booking.phonePlaceholder')}
          maxLength={20}
          required
          aria-required="true"
          aria-invalid={Boolean(errors.phone)}
          aria-describedby={errors.phone ? 'phone-error' : 'phone-hint'}
          className={fieldClass}
        />
        {error('phone') ?? (
          <p id="phone-hint" className="mt-1 text-sm text-text-secondary">
            {t('booking.phoneHint')}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="email" className="mb-2 block font-semibold text-text-primary">
          {t('booking.emailLabel')}
        </label>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={values.email}
          onChange={(e) => onChange({ email: e.target.value })}
          placeholder={t('booking.emailPlaceholder')}
          maxLength={254}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : 'email-hint'}
          className={fieldClass}
        />
        {error('email') ?? (
          <p id="email-hint" className="mt-1 text-sm text-text-secondary">
            {t('booking.emailHint')}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="comment" className="mb-2 block font-semibold text-text-primary">
          {t('booking.commentLabel')}
        </label>
        <textarea
          id="comment"
          value={values.comment}
          onChange={(e) => onChange({ comment: e.target.value })}
          placeholder={t('booking.commentPlaceholder')}
          maxLength={1000}
          className={`${fieldClass} min-h-24`}
        />
      </div>
      {/* Honeypot: invisible to people, filled by naive bots. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" tabIndex={-1} autoComplete="off" value={values.honeypot} onChange={(e) => onChange({ honeypot: e.target.value })} />
      </div>

      <section aria-labelledby="review-heading" className="rounded-card bg-bg-light p-4 sm:p-6">
        <h3 id="review-heading" className="mb-4 text-base font-semibold tracking-normal text-text-primary">
          {t('booking.step5Title')}
        </h3>
        <dl className="space-y-3">
          {review.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 border-b border-border-light pb-3">
              <dt className="text-text-secondary">{label}</dt>
              <dd className="text-right font-semibold text-text-primary">{value}</dd>
            </div>
          ))}
          <div className="flex justify-between pt-1">
            <dt className="text-lg font-semibold text-text-primary">{t('booking.total')}</dt>
            <dd className="text-2xl font-bold text-brand-strong">{totalLabel}</dd>
          </div>
        </dl>
      </section>

      <p className="rounded-card border border-brand/30 bg-brand-soft p-4 text-sm text-text-primary">{t('booking.prepayment')}</p>

      <div>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={values.agree}
            onChange={(e) => onChange({ agree: e.target.checked })}
            required
            aria-required="true"
            aria-invalid={Boolean(errors.agree)}
            aria-describedby={errors.agree ? 'agree-error' : undefined}
            className="mt-0.5 h-6 w-6 shrink-0 accent-brand-strong"
          />
          <span className="text-sm text-text-secondary">
            {t('booking.agreeBefore')}
            <LocaleLink href="/terms" className="text-brand-ink underline underline-offset-2" target="_blank">
              {t('booking.agreeTerms')}
            </LocaleLink>
            {t('booking.agreeBetween')}
            <LocaleLink href="/privacy" className="text-brand-ink underline underline-offset-2" target="_blank">
              {t('booking.agreePrivacy')}
            </LocaleLink>
            {t('booking.agreeAfter')}
          </span>
        </label>
        {error('agree')}
      </div>
    </div>
  );
}
