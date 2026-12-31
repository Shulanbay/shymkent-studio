import { readFileSync } from 'node:fs';
import { globSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionError } from '@/lib/admin/action-state';
import { RuleError } from '@/lib/admin/errors';
import {
  DICTIONARY,
  createFormat,
  createT,
  decodeMessage,
  encodeMessage,
  keyForRussian,
  messagesFor,
  missingKeys,
  serverMessageIndex,
  translate,
} from '@/lib/admin-i18n';
import { ADMIN_LOCALES, DEFAULT_ADMIN_LOCALE, FALLBACK_ADMIN_LOCALE, INTL_LOCALE, isAdminLocale } from '@/lib/admin-i18n/config';
import type { Entry } from '@/lib/admin-i18n/define';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminNav } from '@/lib/admin/navigation';
import { ZodError, z } from 'zod';

const entries = Object.entries(DICTIONARY as Record<string, Entry>);

describe('CRM languages', () => {
  it('ru, kk and en; Russian by default; English fallback', () => {
    expect(ADMIN_LOCALES).toEqual(['ru', 'kk', 'en']);
    expect(DEFAULT_ADMIN_LOCALE).toBe('ru');
    expect(FALLBACK_ADMIN_LOCALE).toBe('en');
    expect(INTL_LOCALE).toEqual({ ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' });
    expect(isAdminLocale('kk')).toBe(true);
    expect(isAdminLocale('de')).toBe(false);
  });

  it('every text exists in all three languages', () => {
    expect(missingKeys('ru')).toEqual([]);
    expect(missingKeys('kk')).toEqual([]);
    for (const [key, e] of entries) {
      expect(e.en.trim(), key).not.toBe('');
      expect(e.ru?.trim(), key).not.toBe('');
      expect(e.kk?.trim(), key).not.toBe('');
    }
  });

  it('keeps the same placeholders in every language', () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, e] of entries) {
      expect(vars(e.ru!), key).toEqual(vars(e.en));
      expect(vars(e.kk!), key).toEqual(vars(e.en));
    }
  });

  it('Kazakh texts contain no Russian sentences (function words like «и», «в», «на», «для»)', () => {
    const russianWords = /(^|[\s(«"—,])(и|в|во|на|для|по|от|из|что|или|это|нет|без|при|если|уже|только|все|будет|можно|нельзя)(?=[\s,.:;!?»")]|$)/i;
    // The Russian holiday word in the working-hours exception format is part of the input syntax.
    const allowed = new Set(['st.exceptions']);
    const offenders = entries.filter(([key, e]) => !allowed.has(key) && russianWords.test(e.kk!)).map(([key, e]) => `${key}: ${e.kk}`);
    expect(offenders).toEqual([]);
  });

  it('English texts contain no Cyrillic', () => {
    const offenders = entries.filter(([key, e]) => key !== 'st.exceptions' && /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(e.en)).map(([k]) => k);
    expect(offenders).toEqual([]);
  });

  it('falls back to English for a missing translation and never invents text for an unknown key', () => {
    const dict: Record<string, Entry> = { 'x.onlyEn': { en: 'Only English', ru: 'Только русский' } };
    expect(translate('kk', 'x.onlyEn', undefined, dict)).toBe('Only English');
    expect(translate('ru', 'x.onlyEn', undefined, dict)).toBe('Только русский');
    expect(translate('kk', 'x.unknown', undefined, dict)).toBe('x.unknown');
    // The client gets the fallback already applied.
    expect(messagesFor('kk')['nav.analytics']).toBe('Аналитика');
  });

  it('translates with values and nested keys', () => {
    const t = createT('en');
    expect(t('common.total', { n: 5 })).toBe('Total: 5');
    expect(t('rule.bookingTransition', { from: '@bookingStatus.CANCELLED', to: '@bookingStatus.CONFIRMED' })).toBe('The booking cannot be moved from “Cancelled” to “Confirmed”');
    expect(createT('kk')('nav.users')).toBe('Қызметкерлер');
    expect(labelOf(createT('kk'), 'bookingStatus', 'CONFIRMED')).toBe('Расталды');
    expect(labelOf(createT('en'), 'leadSource', 'my-custom-source')).toBe('my-custom-source');
  });
});

describe('unified CRM navigation', () => {
  it('uses the common six real destinations and localized labels', () => {
    const primary = getAdminNav('OWNER').filter((item) => item.group === 'primary');
    expect(primary.map((item) => item.href)).toEqual(['/admin', '/admin/bookings', '/admin/clients', '/admin/settings/catalog', '/admin/payments', '/admin/settings']);
    expect(primary.map((item) => createT('en')(item.label))).toEqual(['Dashboard', 'Bookings', 'Clients', 'Services', 'Finance', 'Settings']);
    expect(primary.map((item) => createT('ru')(item.label))).toEqual(['Главная', 'Бронирования', 'Клиенты', 'Услуги', 'Финансы', 'Настройки']);
  });
  it('preserves narrow staff permissions', () => {
    expect(getAdminNav('ANALYST').map((item) => item.href)).toEqual(['/admin/analytics', '/admin/account']);
    expect(getAdminNav('MARKETER').map((item) => item.href)).toEqual(['/admin/analytics', '/admin/marketing/landings', '/admin/marketing', '/admin/account']);
    expect(getAdminNav('OPERATOR').map((item) => item.href)).not.toContain('/admin/payments');
    expect(getAdminNav('MANAGER').map((item) => item.href)).not.toContain('/admin/settings/catalog');
  });
  it('does not expose Russian-only status options in English', () => {
    expect(labelOf(createT('en'), 'bookingStatus', 'CONFIRMED')).toBe('Confirmed');
    expect(labelOf(createT('en'), 'paymentStatus', 'PAID')).toBe('Paid');
  });
});

describe('locale formatting (Asia/Almaty, currency never converted)', () => {
  const at = new Date('2026-11-20T10:05:00Z'); // 15:05 in Almaty
  it('dates and times', () => {
    expect(createFormat('ru').dateTime(at)).toBe('20.11.2026, 15:05');
    expect(createFormat('kk').dateTime(at)).toBe('20.11.2026, 15:05');
    expect(createFormat('en').dateTime(at)).toBe('11/20/2026, 15:05');
    expect(createFormat('ru').dayLong(at)).toBe('пятница, 20 ноября');
    expect(createFormat('kk').dayLong(at)).toBe('20 қараша, жұма');
    expect(createFormat('en').dayLong(at)).toBe('Friday, November 20');
    expect(createFormat('en').day('2026-12-01')).toBe('12/01/2026');
    expect(createFormat('ru').date(null)).toBe('—');
  });

  it('numbers, percents and money in tenge', () => {
    expect(createFormat('ru').number(1234567.5)).toBe('1 234 567,5');
    expect(createFormat('kk').number(1234567.5)).toBe('1 234 567,5');
    expect(createFormat('en').number(1234567.5)).toBe('1,234,567.5');
    expect(createFormat('ru').percent(12.5)).toBe('12,5 %');
    expect(createFormat('kk').percent(12.5)).toBe('12,5%');
    expect(createFormat('en').percent(12.5)).toBe('12.5%');
    expect(createFormat('en').change(-3.2)).toBe('−3.2%');
    expect(createFormat('ru').change(10)).toBe('+10 %');
    expect(createFormat('ru').money(30000)).toBe('30 000 ₸');
    expect(createFormat('kk').money(30000)).toBe('30 000 ₸');
    expect(createFormat('en').money(30000)).toBe('₸30,000');
    expect(createFormat('en').duration(30)).toBe('30 h');
    expect(createFormat('kk').duration(60)).toBe('2,5 күн');
  });
});

describe('server messages are translatable', () => {
  it('RuleError keeps the Russian message and carries the key', () => {
    const e = new RuleError('rule.refundTooMuch', { paid: 5000 });
    expect(e.message).toBe('Нельзя вернуть больше оплаченного (оплачено 5000 ₸)');
    expect(actionError(e)).toMatchObject({ errorKey: 'rule.refundTooMuch', vars: { paid: 5000 } });
    // A fixed Russian text is found in the dictionary by its text.
    expect(actionError(new RuleError('Заказ не найден'))).toMatchObject({ error: 'Заказ не найден', errorKey: 'rule.bookingNotFound' });
  });

  it('validation messages: encoded keys and Russian texts', () => {
    const encoded = encodeMessage('rule.numMax', { label: '@rule.lblPrice', max: 10 });
    expect(decodeMessage(encoded)).toEqual({ key: 'rule.numMax', vars: { label: '@rule.lblPrice', max: 10 } });
    const zerr = (() => {
      try {
        z.number().max(10, encoded).parse(11);
      } catch (e) {
        return e as ZodError;
      }
    })()!;
    expect(actionError(zerr)).toMatchObject({ error: 'Цена: не больше 10', errorKey: 'rule.numMax' });
    expect(createT('en')('rule.numMax', { label: '@rule.lblPrice', max: 10 })).toBe('Price: at most 10');
    expect(keyForRussian('Пароли не совпадают')).toBe('rule.pwMismatch');
    expect(serverMessageIndex()['Сохранено']).toBe('msg.saved');
  });

  it('every fixed Russian message the CRM server can return has a translation', () => {
    const files = [
      ...globSync('lib/admin/*.ts'),
      'lib/payments/card.ts',
      ...globSync('app/admin/**/actions.ts'),
      'lib/settings-schema.ts',
      'lib/auth/password.ts',
      'lib/landing/store.ts',
      'lib/landing/blocks.ts',
      'lib/marketing/tracking.ts',
      'lib/marketing/tracking-store.ts',
    ].filter((f) => !/(labels|format|metrics|errors|action-state)\.ts$/.test(f));
    const missing: string[] = [];
    const pattern = /(?:RuleError\(|message: |error: |, |\()'([^'\n]*[А-Яа-яЁё][^'\n]*)'/g;
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(pattern)) {
        const line = src.slice(src.lastIndexOf('\n', m.index) + 1, src.indexOf('\n', m.index));
        if (/^\s*(\/\/|\*)/.test(line) || /\b(title|checklist|city|address|addressKk|studioName|note|buttonLabel)\s*:/.test(line)) continue;
        if (!keyForRussian(m[1])) missing.push(`${file}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
