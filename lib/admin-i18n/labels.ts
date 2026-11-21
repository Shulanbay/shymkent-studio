import { isMessageKey, type Translate } from './index';

export type LabelGroup =
  | 'bookingStatus'
  | 'paymentStatus'
  | 'paymentMethod'
  | 'tourStatus'
  | 'tourFormat'
  | 'leadStatus'
  | 'leadSource'
  | 'paymentKind'
  | 'entryStatus'
  | 'taskType'
  | 'taskStatus'
  | 'taskPriority'
  | 'activity'
  | 'role';

/** Label of an enum value in the user's language; an unknown value is shown as is (it is data, not a key). */
export function labelOf(t: Translate, group: LabelGroup, value: string | null | undefined): string {
  if (!value) return '—';
  const key = `${group}.${value}`;
  return isMessageKey(key) ? t(key) : value;
}
