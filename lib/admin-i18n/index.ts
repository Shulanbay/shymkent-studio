// CRM translations and locale-aware formatting. Pure module (server, browser, tests).
//
//   t('nav.analytics')                 → "Analytics" / "Аналитика" / "Аналитика"
//   t('common.total', { n: 5 })        → "Total: 5"
// Missing text in the chosen language → English; an unknown key → the key
// itself (tests make sure no key is missing, so a raw key never reaches the UI).

import { ADMIN_LOCALES, INTL_LOCALE, type AdminLocale } from './config';
import type { Entry } from './define';
import { analytics } from './dict/analytics';
import { common } from './dict/common';
import { crm } from './dict/crm';
import { labels } from './dict/labels';
import { marketing } from './dict/marketing';
import { rules } from './dict/rules';
import { settings } from './dict/settings';

export const DICTIONARY = { ...common, ...analytics, ...labels, ...rules, ...crm, ...settings, ...marketing } satisfies Record<string, Entry>;
export type MessageKey = keyof typeof DICTIONARY;
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

const ENTRIES = DICTIONARY as Record<string, Entry>;

export function isMessageKey(key: unknown): key is MessageKey {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(ENTRIES, key);
}

/** A value "@some.key" is itself a dictionary key (e.g. a status name inside a message). */
function interpolate(text: string, vars: Vars | undefined, resolve: (key: string) => string): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => {
    if (!(name in vars)) return m;
    const v = vars[name];
    return typeof v === 'string' && v.startsWith('@') && v.length > 1 ? resolve(v.slice(1)) : String(v);
  });
}

/** Text of one key in one language, with the English fallback. */
export function translate(locale: AdminLocale, key: string, vars?: Vars, dictionary: Record<string, Entry> = ENTRIES): string {
  const entry = dictionary[key];
  if (!entry) return key;
  return interpolate(entry[locale] ?? entry.en, vars, (k) => translate(locale, k, undefined, dictionary));
}

/** A validation message that carries a key and values (zod messages must be strings). */
export function encodeMessage(key: MessageKey, vars?: Vars): string {
  return `i18n:${key}${vars ? `|${JSON.stringify(vars)}` : ''}`;
}
export function decodeMessage(text: string): { key: MessageKey; vars?: Vars } | null {
  const m = /^i18n:([\w.]+)(?:\|(\{.*\}))?$/s.exec(text);
  if (!m || !isMessageKey(m[1])) return null;
  try {
    return { key: m[1], vars: m[2] ? (JSON.parse(m[2]) as Vars) : undefined };
  } catch {
    return { key: m[1] };
  }
}

export function createT(locale: AdminLocale): Translate {
  return (key, vars) => translate(locale, key, vars);
}

let RU_INDEX: Map<string, MessageKey> | null = null;
/** Key of a fixed Russian text (messages of business rules and validation), if the dictionary has it. */
export function keyForRussian(text: string): MessageKey | undefined {
  if (!RU_INDEX) {
    RU_INDEX = new Map();
    for (const [key, entry] of Object.entries(ENTRIES)) if (entry.ru && !RU_INDEX.has(entry.ru)) RU_INDEX.set(entry.ru, key as MessageKey);
  }
  return RU_INDEX.get(text);
}

/** Flat key → text map for one language (fallback already applied), sent to client components. */
export function messagesFor(locale: AdminLocale): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(ENTRIES)) out[key] = entry[locale] ?? entry.en;
  return out;
}

/** Russian text → key, for messages returned by Server Actions (rule.* / msg.*), so forms can translate them. */
export function serverMessageIndex(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(ENTRIES)) if ((key.startsWith('rule.') || key.startsWith('msg.')) && entry.ru) out[entry.ru] = key;
  return out;
}

/** Keys whose text in `locale` is missing (falls back to English). */
export function missingKeys(locale: AdminLocale): string[] {
  return Object.entries(ENTRIES)
    .filter(([, e]) => !e[locale])
    .map(([k]) => k);
}

// ─── Formatting ──────────────────────────────────────────────────────────────

const TZ = 'Asia/Almaty';

export interface Formatters {
  locale: AdminLocale;
  intl: string;
  dateTime(d: Date | null | undefined): string;
  date(d: Date | null | undefined): string;
  time(d: Date | null | undefined): string;
  dayLong(d: Date | null | undefined): string;
  /** "YYYY-MM-DD" (a studio calendar day) → localized date. */
  day(isoDay: string): string;
  number(n: number | null | undefined): string;
  /** Value already in percent (12.5 → "12.5%"). */
  percent(n: number | null | undefined): string;
  /** Signed change in percent ("+12.5%" / "−3%"). */
  change(n: number): string;
  /** Whole tenge, the currency is never converted. */
  money(n: number | null | undefined, currency?: string): string;
  /** Hours → "5 h" / "2.5 d" in the locale's units. */
  duration(hours: number | null | undefined): string;
}

const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();
function dtf(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d|${locale}|${JSON.stringify(opts)}`;
  let f = cache.get(key) as Intl.DateTimeFormat | undefined;
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: TZ, ...opts });
    cache.set(key, f);
  }
  return f;
}
function nf(locale: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `n|${locale}|${JSON.stringify(opts)}`;
  let f = cache.get(key) as Intl.NumberFormat | undefined;
  if (!f) {
    f = new Intl.NumberFormat(locale, opts);
    cache.set(key, f);
  }
  return f;
}
// Narrow no-break spaces from ICU look odd in tables; use regular spaces.
const clean = (s: string) => s.replace(/[  ]/g, ' ');
const DASH = '—';

export function createFormat(locale: AdminLocale): Formatters {
  const intl = INTL_LOCALE[locale];
  const t = createT(locale);
  return {
    locale,
    intl,
    dateTime: (d) => (d ? clean(dtf(intl, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)) : DASH),
    date: (d) => (d ? clean(dtf(intl, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)) : DASH),
    time: (d) => (d ? clean(dtf(intl, { hour: '2-digit', minute: '2-digit', hour12: false }).format(d)) : DASH),
    dayLong: (d) => (d ? clean(dtf(intl, { weekday: 'long', day: 'numeric', month: 'long' }).format(d)) : DASH),
    day: (iso) => {
      const d = new Date(`${iso}T12:00:00+05:00`);
      return Number.isNaN(d.getTime()) ? iso : clean(dtf(intl, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d));
    },
    number: (n) => (n === null || n === undefined ? DASH : clean(nf(intl, { maximumFractionDigits: 2 }).format(n))),
    percent: (n) => (n === null || n === undefined ? DASH : clean(nf(intl, { style: 'percent', maximumFractionDigits: 1 }).format(n / 100))),
    change: (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${clean(nf(intl, { style: 'percent', maximumFractionDigits: 1 }).format(Math.abs(n) / 100))}`,
    money: (n, currency = 'KZT') =>
      n === null || n === undefined ? DASH : clean(nf(intl, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }).format(n)),
    duration: (h) => {
      if (h === null || h === undefined) return DASH;
      if (h < 48) return t('fmt.hours', { n: clean(nf(intl, { maximumFractionDigits: 1 }).format(h)) });
      return t('fmt.days', { n: clean(nf(intl, { maximumFractionDigits: 1 }).format(h / 24)) });
    },
  };
}

export { ADMIN_LOCALES };
