'use client';

import { useEffect, useState } from 'react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import type { Slot } from '@/lib/booking/availability-client';
import { TimeOptions } from './TimeOptions';
import type { Translate } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  slots: Slot[];
  value: string;
  /** "6 октября, вторник" */
  dayLabel: string;
  onConfirm: (time: string) => void;
  t: Translate;
}

/** Time picker for phones: nothing is chosen until the visitor confirms. */
export function TimeSheet({ open, onClose, slots, value, dayLabel, onConfirm, t }: Props) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('booking.timeSheetTitle')}
      description={`${dayLabel} · ${t('booking.tzSuffix')}`}
      closeLabel={t('booking.close')}
      footer={
        <button
          type="button"
          disabled={!draft}
          onClick={() => {
            onConfirm(draft);
            onClose();
          }}
          className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
        >
          {draft ? t('booking.confirmTime', { time: draft }) : t('booking.pickTime')}
        </button>
      }
    >
      <TimeOptions slots={slots} value={draft} onChange={setDraft} name="time-sheet" t={t} />
    </BottomSheet>
  );
}
