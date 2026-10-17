import { afterEach, describe, expect, it } from 'vitest';
import { summarizeDays } from '@/lib/availability';
import {
  dayCardParts,
  formatDayLabel,
  formatTimeRange,
  groupSlots,
  listDates,
  monthGrid,
  monthTitle,
  nextFreeDate,
  periodOf,
  shiftMonth,
} from '@/lib/booking-dates';
import { AvailabilityError, createAvailabilityLoader, isAbortError } from '@/lib/booking/availability-client';
import { type Review, publishedReviews, REVIEWS } from '@/lib/reviews';
import { DEFAULT_WORKING_HOURS } from '@/lib/settings-schema';
import { zonedTimeToUtc } from '@/lib/time';

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

describe('date labels (RU / KK) without browser locale data', () => {
  it('formats a day naturally in both languages', () => {
    expect(formatDayLabel('2026-10-06', 'ru')).toBe('6 октября, вторник');
    expect(formatDayLabel('2026-10-06', 'kk')).toBe('6 қазан, сейсенбі');
    expect(formatDayLabel('2027-01-03', 'ru')).toBe('3 января, воскресенье');
    expect(formatDayLabel('2027-01-03', 'kk')).toBe('3 қаңтар, жексенбі');
    expect(dayCardParts('2026-10-06', 'ru')).toEqual({ weekday: 'вт', day: 6, month: 'окт' });
    expect(dayCardParts('2026-10-06', 'kk')).toEqual({ weekday: 'сс', day: 6, month: 'қаз' });
    expect(monthTitle(2026, 10, 'ru')).toBe('Октябрь 2026');
    expect(monthTitle(2026, 10, 'kk')).toBe('Қазан 2026');
  });

  it('does not depend on the device time zone', () => {
    for (const tz of ['America/New_York', 'Pacific/Kiritimati']) {
      process.env.TZ = tz;
      expect(formatDayLabel('2026-10-06', 'ru')).toBe('6 октября, вторник');
      expect(listDates('2026-12-30', 4)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    }
  });

  it('builds a Monday-first month grid and moves between months', () => {
    const grid = monthGrid(2026, 10); // 1 October 2026 is a Thursday
    expect(grid[0]).toEqual([null, null, null, '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']);
    expect(grid.flat().filter(Boolean)).toHaveLength(31);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(monthGrid(2028, 2).flat().filter(Boolean)).toHaveLength(29);
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
  });

  it('shows the session as a range and groups slots by part of the day', () => {
    expect(formatTimeRange('15:30', 90)).toBe('15:30–17:00');
    expect(formatTimeRange('21:00', 60)).toBe('21:00–22:00');
    expect([periodOf('10:00'), periodOf('11:30'), periodOf('12:00'), periodOf('16:30'), periodOf('17:00'), periodOf('21:00')]).toEqual([
      'morning',
      'morning',
      'day',
      'day',
      'evening',
      'evening',
    ]);
    const groups = groupSlots([{ time: '10:00' }, { time: '12:30' }, { time: '13:00' }]);
    expect(groups.map((g) => [g.period, g.slots.length])).toEqual([
      ['morning', 1],
      ['day', 2],
    ]);
    expect(groupSlots([])).toEqual([]);
  });

  it('finds the nearest free day', () => {
    const days = [
      { date: '2026-10-05', status: 'full' as const, slots: 0 },
      { date: '2026-10-06', status: 'closed' as const, slots: 0 },
      { date: '2026-10-07', status: 'free' as const, slots: 4 },
    ];
    expect(nextFreeDate(days, '2026-10-05')).toBe('2026-10-07');
    expect(nextFreeDate(days, '2026-10-08')).toBeNull();
  });
});

describe('day summary uses the same rules as the slot list', () => {
  const now = zonedTimeToUtc('2026-11-18', '09:00');
  const base = { durationMinutes: 60, bufferBeforeMinutes: 15, bufferAfterMinutes: 15, stepMinutes: 30, busy: [], now };

  it('marks closed days, fully booked days and free days (Asia/Almaty, UTC+5)', () => {
    const hours = { ...DEFAULT_WORKING_HOURS, days: { ...DEFAULT_WORKING_HOURS.days, '7': null }, exceptions: { '2026-11-24': null } };
    const wholeDay = [{ from: zonedTimeToUtc('2026-11-20', '09:00'), until: zonedTimeToUtc('2026-11-20', '23:00') }];
    const days = summarizeDays(['2026-11-19', '2026-11-20', '2026-11-22', '2026-11-24', '2026-11-17'], { ...base, hours, busy: wholeDay });
    expect(days.map((d) => d.status)).toEqual(['free', 'full', 'closed', 'closed', 'full']);
    expect(days[0].slots).toBe(23); // 10:00 … 21:00 every 30 minutes
    // Today: only starts after the lead time remain (now is 09:00, lead 2 h → from 11:00).
    expect(summarizeDays(['2026-11-18'], { ...base, hours })[0].slots).toBe(21);
  });
});

describe('availability loader', () => {
  const slot = (time: string) => ({ time, startAt: '', endAt: '' });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it('loads slots, reuses a fresh answer and refetches after the TTL or on force', async () => {
    let clock = 0;
    const calls: string[] = [];
    const loader = createAvailabilityLoader({
      now: () => clock,
      ttlMs: 20_000,
      fetch: async (url) => {
        calls.push(url);
        return json({ slots: [slot('10:00')] });
      },
    });
    const q = { room: 'small', service: 'starter', duration: 60, date: '2026-10-06' };
    expect(await loader.loadSlots(q)).toEqual([slot('10:00')]);
    await loader.loadSlots(q);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('/api/availability?room=small&service=starter&date=2026-10-06&duration=60');
    clock = 25_000;
    await loader.loadSlots(q);
    expect(calls).toHaveLength(2);
    await loader.loadSlots(q, { force: true });
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain('_=');
    loader.invalidate();
    await loader.loadSlots(q);
    expect(calls).toHaveLength(4);
  });

  it('a newer date cancels the request for the previous one (no stale answer wins)', async () => {
    const pending: { url: string; resolve: (r: Response) => void; signal?: AbortSignal }[] = [];
    const loader = createAvailabilityLoader({
      fetch: (url, init) =>
        new Promise<Response>((resolve, reject) => {
          pending.push({ url, resolve, signal: init?.signal });
          init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    });
    const base = { room: 'small', service: 'starter', duration: 60 };
    const first = loader.loadSlots({ ...base, date: '2026-10-06' });
    const second = loader.loadSlots({ ...base, date: '2026-10-07' });
    const firstResult = first.catch((e: unknown) => e);
    pending[1].resolve(json({ slots: [slot('12:00')] }));
    expect(await second).toEqual([slot('12:00')]);
    expect(pending[0].signal?.aborted).toBe(true);
    expect(isAbortError(await firstResult)).toBe(true);
  });

  it('reports offline, server and rate-limit errors separately', async () => {
    const q = { room: 'small', service: 'starter', duration: 60, date: '2026-10-06' };
    const offline = createAvailabilityLoader({ fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });
    await expect(offline.loadSlots(q)).rejects.toMatchObject({ kind: 'offline' });
    const server = createAvailabilityLoader({ fetch: async () => json({}, 500) });
    await expect(server.loadSlots(q)).rejects.toBeInstanceOf(AvailabilityError);
    await expect(server.loadSlots(q)).rejects.toMatchObject({ kind: 'server', status: 500 });
    const limited = createAvailabilityLoader({ fetch: async () => json({}, 429) });
    await expect(limited.loadSlots(q)).rejects.toMatchObject({ kind: 'rate_limited' });
    // A failed answer is not cached.
    let ok = false;
    const flaky = createAvailabilityLoader({ fetch: async () => (ok ? json({ slots: [] }) : json({}, 500)) });
    await expect(flaky.loadSlots(q)).rejects.toBeTruthy();
    ok = true;
    expect(await flaky.loadSlots(q)).toEqual([]);
  });

  it('the ribbon and the calendar load days independently, one request each', async () => {
    const calls: string[] = [];
    const loader = createAvailabilityLoader({
      fetch: async (url) => {
        calls.push(url);
        return json({ days: [{ date: '2026-10-06', status: 'free', slots: 3 }] });
      },
    });
    const q = { room: 'large', service: 'pro', duration: 90, from: '2026-10-06', days: 14 };
    const [ribbon, calendar] = await Promise.all([loader.loadDays(q), loader.loadDays({ ...q, from: '2026-11-01', days: 30 }, { channel: 'calendar' })]);
    expect(ribbon).toHaveLength(1);
    expect(calendar).toHaveLength(1);
    expect(calls).toEqual([
      '/api/availability/days?room=large&service=pro&from=2026-10-06&days=14&duration=90',
      '/api/availability/days?room=large&service=pro&from=2026-11-01&days=30&duration=90',
    ]);
    await loader.loadDays(q);
    expect(calls).toHaveLength(2);
  });
});

describe('reviews are never invented', () => {
  it('ships with no reviews until the owner provides real ones', () => {
    expect(REVIEWS).toEqual([]);
    expect(publishedReviews()).toEqual([]);
  });
  it('publishes only entries with consent, text, source and a safe link', () => {
    const ok: Review = { author: 'Имя', text: 'Текст', lang: 'ru', source: '2ГИС', sourceUrl: 'https://2gis.kz/x', consent: true };
    const list = [ok, { ...ok, text: ' ' }, { ...ok, sourceUrl: 'http://insecure.example' }, { ...ok, consent: false as unknown as true }, { ...ok, source: '' }];
    expect(publishedReviews(list)).toEqual([ok]);
  });
});
