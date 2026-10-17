import type { Translate } from './types';

/** "Шаг 2 из 4" with a segmented bar (decorative: the text carries the meaning). */
export function BookingProgress({ step, total, t }: { step: number; total: number; t: Translate }) {
  return (
    <div className="mb-6">
      <p className="mb-2 text-sm font-semibold text-brand-ink">{t('booking.progress', { n: step, total })}</p>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i < step ? 'bg-brand-gradient' : 'bg-border-light'}`} />
        ))}
      </div>
    </div>
  );
}
