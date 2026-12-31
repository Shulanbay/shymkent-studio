import { describe, expect, it } from 'vitest';
import { bookingAdminEmail, bookingClientEmail, clientEmail, tourAdminEmail } from '@/lib/notifications/templates';
import { DEFAULT_CANCELLATION_POLICY, policyTexts } from '@/lib/policy';
import { DEFAULT_STUDIO_CONTACTS } from '@/lib/settings-schema';
import { sanitizeError, sanitizeText } from '@/lib/sanitize';

const data = {
  number: 'SS-00001',
  serviceName: 'Starter — только запись',
  roomName: 'Большая студия',
  date: '20.11.2026',
  time: '12:00–13:00',
  durationMinutes: 60,
  participants: 2,
  total: 20_000,
  clientName: '<script>alert(1)</script>',
  clientPhone: '+7 700 000 00 01',
  clientEmail: 'a"b@example.test',
  comment: '<img src=x onerror=alert(1)>\nвторая строка',
  crmUrl: 'http://localhost:3000/admin/bookings/abc',
};

describe('email templates', () => {
  it('escape every user-supplied value in HTML', () => {
    const email = bookingAdminEmail(data);
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<img');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('a&quot;b@example.test');
  });

  it('keep subjects on one line', () => {
    expect(bookingAdminEmail({ ...data, roomName: 'A\r\nBcc: x@y.z' }).subject).not.toMatch(/[\r\n]/);
  });

  it('write to the client in their language, with the cancellation policy', () => {
    const ru = bookingClientEmail(data, 'ru', policyTexts(DEFAULT_CANCELLATION_POLICY, 'ru'));
    const kk = bookingClientEmail(data, 'kk', policyTexts(DEFAULT_CANCELLATION_POLICY, 'kk'));
    expect(ru.subject).toContain('получена');
    expect(ru.html).toContain('более чем за 48 часов');
    expect(ru.html).toContain('Kaspi');
    expect(ru.html).not.toMatch(/налич/i);
    expect(kk.subject).toContain('қабылданды');
    expect(kk.html).toContain('48');
    expect(kk.html).not.toContain('<script>');
  });

  it('welcome uses the current studio settings and actual participant count, not guessed contacts or assets', () => {
    const contacts = {
      ...DEFAULT_STUDIO_CONTACTS,
      phone: '+7 700 111 22 33',
      whatsapp: '77009998877',
      email: 'studio@example.test',
      city: 'Шымкент',
      address: 'Проверенный адрес',
      addressKk: 'Тексерілген мекенжай',
      mapUrl: 'https://maps.example.test/?x=1&y=2',
    };
    const ru = bookingClientEmail(data, 'ru', policyTexts(DEFAULT_CANCELLATION_POLICY, 'ru'), contacts);
    expect(ru.text).toContain('Это ещё не подтверждение');
    expect(ru.text).toContain('Время (Шымкент, UTC+5): 12:00–13:00');
    expect(ru.text).toContain('Длительность: 60 мин');
    expect(ru.text).toContain('Участников: 2');
    expect(ru.text).toContain('studio@example.test');
    expect(ru.text).toContain('+7 700 111 22 33');
    expect(ru.text).toContain('WhatsApp +77009998877');
    expect(ru.text).toContain('Проверенный адрес');
    expect(ru.html).toContain('href="https://maps.example.test/?x=1&amp;y=2"');
    expect(ru.text).not.toMatch(/\.pdf|скидк/i);
    const kk = bookingClientEmail(data, 'kk', policyTexts(DEFAULT_CANCELLATION_POLICY, 'kk'), contacts);
    expect(kk.text).toContain('Тексерілген мекенжай');
    expect(kk.text).toContain('Қатысушылар: 2');
    expect(kk.text).toContain('Картаны ашу');
    const confirmed = clientEmail('confirmed', 'ru', { ...data, contacts });
    expect(confirmed.text).toContain('Время закреплено за вами');
    expect(confirmed.text).not.toContain('Это ещё не подтверждение');
    const noMap = clientEmail('received', 'ru', { ...data, contacts: { ...contacts, mapUrl: 'javascript:alert(1)' } });
    expect(noMap.html).not.toContain('javascript:');
    expect(noMap.text).not.toContain('Открыть карту');
  });

  it('tour notification escapes input', () => {
    const email = tourAdminEmail({ number: 'T-00001', date: '20.11.2026', time: '15:00–15:15', clientName: '<b>x</b>', clientPhone: '+7', crmUrl: 'u' });
    expect(email.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('sanitizeError', () => {
  it('removes emails, phone numbers and tokens and caps length', () => {
    const text = sanitizeText('Invalid recipient client@example.com phone +7 700 123 45 67 token ya29.a0AfH6SMBx');
    expect(text).not.toContain('client@example.com');
    expect(text).not.toContain('700 123');
    expect(text).not.toContain('ya29');
    expect(sanitizeText('x'.repeat(2000)).length).toBeLessThanOrEqual(501);
  });
  it('includes error codes', () => {
    const error = Object.assign(new Error('boom'), { code: 'EAUTH' });
    expect(sanitizeError(error)).toBe('[EAUTH] Error: boom');
  });
});
