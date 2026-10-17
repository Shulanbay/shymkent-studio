'use client';

import { groupSlots } from '@/lib/booking-dates';
import type { Slot } from '@/lib/booking/availability-client';
import type { Translate } from './types';

interface Props {
  slots: Slot[];
  value: string;
  onChange: (time: string) => void;
  /** Radio group name (the inline list and the sheet never share one). */
  name: string;
  t: Translate;
}

/** Free start times grouped into morning / day / evening. Only real slots from the server are listed. */
export function TimeOptions({ slots, value, onChange, name, t }: Props) {
  return (
    <div className="space-y-5">
      {groupSlots(slots).map((group) => (
        <fieldset key={group.period} className="min-w-0">
          <legend className="mb-2 text-sm font-semibold text-text-secondary">{t(`booking.period.${group.period}`)}</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {group.slots.map((slot) => (
              <label
                key={slot.time}
                className={`flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border-2 text-base font-semibold transition focus-within:ring-2 focus-within:ring-brand-strong ${
                  value === slot.time ? 'border-transparent bg-brand-gradient text-on-brand' : 'border-border-light bg-white hover:border-brand'
                }`}
              >
                <input type="radio" name={name} value={slot.time} checked={value === slot.time} onChange={() => onChange(slot.time)} className="sr-only" />
                {slot.time}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
