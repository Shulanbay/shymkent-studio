// Calendar helpers for the booking UI. Pure module: dates are "YYYY-MM-DD"
// strings in studio time (Asia/Almaty); nothing here reads the device clock or
// time zone, and Kazakh labels do not depend on the browser's locale data.

import { addDays, isoWeekday, minutesToTime, timeToMinutes } from '@/lib/time';

export type Lang = 'ru' | 'kk';

const WEEKDAYS_LONG: Record<Lang, string[]> = {
  ru: ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'],
  kk: ['дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі', 'жексенбі'],
};
const WEEKDAYS_SHORT: Record<Lang, string[]> = {
  ru: ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'],
  kk: ['дс', 'сс', 'ср', 'бс', 'жм', 'сн', 'жс'],
};
// Russian uses the genitive with a day number ("6 октября"); Kazakh keeps the plain month name ("6 қазан").
const MONTHS_WITH_DAY: Record<Lang, string[]> = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  kk: ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'],
};
const MONTHS_SHORT: Record<Lang, string[]> = {
  ru: ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
  kk: ['қаң', 'ақп', 'нау', 'сәу', 'мам', 'мау', 'шіл', 'там', 'қыр', 'қаз', 'қар', 'жел'],
};
const MONTHS_TITLE: Record<Lang, string[]> = {
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  kk: ['Қаңтар', 'Ақпан', 'Наурыз', 'Сәуір', 'Мамыр', 'Маусым', 'Шілде', 'Тамыз', 'Қыркүйек', 'Қазан', 'Қараша', 'Желтоқсан'],
};

export interface DateParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  /** ISO weekday: 1 = Monday … 7 = Sunday */
  weekday: number;
}

export function dateParts(date: string): DateParts {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day, weekday: isoWeekday(date) };
}

/** "6 октября, вторник" / "6 қазан, сейсенбі". */
export function formatDayLabel(date: string, lang: Lang): string {
  const p = dateParts(date);
  return `${p.day} ${MONTHS_WITH_DAY[lang][p.month - 1]}, ${WEEKDAYS_LONG[lang][p.weekday - 1]}`;
}

/** "6 октября" / "6 қазан". */
export function formatDayMonth(date: string, lang: Lang): string {
  const p = dateParts(date);
  return `${p.day} ${MONTHS_WITH_DAY[lang][p.month - 1]}`;
}

/** Pieces of a date card in the ribbon: "вт" · "6" · "окт". */
export function dayCardParts(date: string, lang: Lang): { weekday: string; day: number; month: string } {
  const p = dateParts(date);
  return { weekday: WEEKDAYS_SHORT[lang][p.weekday - 1], day: p.day, month: MONTHS_SHORT[lang][p.month - 1] };
}

export function weekdayShortNames(lang: Lang): string[] {
  return WEEKDAYS_SHORT[lang];
}

/** "Октябрь 2026" / "Қазан 2026". */
export function monthTitle(year: number, month: number, lang: Lang): string {
  return `${MONTHS_TITLE[lang][month - 1]} ${year}`;
}

/** `count` consecutive dates starting at `from`. */
export function listDates(from: string, count: number): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => addDays(from, i));
}

const pad = (n: number) => String(n).padStart(2, '0');

export function firstOfMonth(year: number, month: number): string {
  return `${year}-${pad(month)}-01`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Month as weeks starting on Monday; cells outside the month are null. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = firstOfMonth(year, month);
  const cells: (string | null)[] = Array.from({ length: isoWeekday(first) - 1 }, () => null);
  for (let d = 1; d <= daysInMonth(year, month); d++) cells.push(`${year}-${pad(month)}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** Next / previous month as { year, month }. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** "15:30" + 90 min → "17:00". */
export function endTime(time: string, durationMinutes: number): string {
  return minutesToTime((timeToMinutes(time) + durationMinutes) % (24 * 60));
}

/** "15:30–17:00". */
export function formatTimeRange(time: string, durationMinutes: number): string {
  return `${time}–${endTime(time, durationMinutes)}`;
}

export type DayPeriod = 'morning' | 'day' | 'evening';

/** Period of a start time: morning before 12:00, day 12:00–16:59, evening from 17:00. */
export function periodOf(time: string): DayPeriod {
  const minutes = timeToMinutes(time);
  if (minutes < 12 * 60) return 'morning';
  return minutes < 17 * 60 ? 'day' : 'evening';
}

/** Slots grouped by period, in order; empty periods are omitted. */
export function groupSlots<T extends { time: string }>(slots: T[]): { period: DayPeriod; slots: T[] }[] {
  const order: DayPeriod[] = ['morning', 'day', 'evening'];
  return order.map((period) => ({ period, slots: slots.filter((s) => periodOf(s.time) === period) })).filter((g) => g.slots.length > 0);
}

// ─── Day availability (ribbon and calendar) ───────────────────────────────────

export type DayStatus = 'free' | 'full' | 'closed';

export interface DayAvailability {
  date: string;
  status: DayStatus;
  /** Number of free start times. */
  slots: number;
}

/** First date with free time on or after `from`, or null. */
export function nextFreeDate(days: DayAvailability[], from: string): string | null {
  return days.find((d) => d.date >= from && d.status === 'free')?.date ?? null;
}
