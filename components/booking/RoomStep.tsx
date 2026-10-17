'use client';

import type { PublicRoom } from '@/lib/catalog-types';
import { optionClass } from './ServiceStep';
import type { Lang, Translate } from './types';

interface Props {
  rooms: PublicRoom[];
  value: string;
  onChange: (slug: string) => void;
  participants: number;
  onParticipants: (n: number) => void;
  capacity: number;
  language: Lang;
  t: Translate;
}

/** Step 2: the room and how many people take part (never more than the room holds). */
export function RoomStep({ rooms, value, onChange, participants, onParticipants, capacity, language, t }: Props) {
  return (
    <div className="space-y-7">
      <fieldset className="min-w-0 space-y-3">
        <legend className="sr-only">{t('booking.room')}</legend>
        {rooms.map((r) => (
          <label key={r.slug} className={optionClass(value === r.slug)}>
            <input type="radio" name="room" value={r.slug} checked={value === r.slug} onChange={() => onChange(r.slug)} className="h-5 w-5 shrink-0 accent-brand-strong" />
            <span className="min-w-0 flex-grow break-words [overflow-wrap:anywhere]">
              <span className="block font-semibold text-text-primary">{language === 'kk' ? r.nameKk : r.nameRu}</span>
              <span className="block text-sm text-text-secondary">{t('booking.participantsMax', { n: r.capacity })}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="mb-2 block font-semibold text-text-primary">{t('booking.participantsLabel')}</legend>
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: capacity }, (_, i) => i + 1).map((n) => (
            <label
              key={n}
              className={`flex h-12 min-w-[56px] cursor-pointer items-center justify-center rounded-xl border-2 px-4 text-base font-semibold transition focus-within:ring-2 focus-within:ring-brand-strong ${
                participants === n ? 'border-transparent bg-brand-gradient text-on-brand' : 'border-border-light hover:border-brand'
              }`}
            >
              <input type="radio" name="participants" value={n} checked={participants === n} onChange={() => onParticipants(n)} className="sr-only" />
              {n}
              <span className="sr-only"> {t('booking.personsUnit')}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
