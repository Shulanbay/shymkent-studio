// Browser-side loader for /api/availability and /api/availability/days.
// Framework-free so it can be unit-tested: the React components only render
// what it returns.
//
//  - one request in flight per kind: starting a new one aborts the previous,
//    so a slow answer for an old date can never overwrite a newer choice;
//  - answers are reused for a short time (the server caches for 10 s too);
//  - `force` bypasses the cache after "this time was just taken".

import type { DayAvailability } from '@/lib/booking-dates';

export interface Slot {
  time: string;
  startAt: string;
  endAt: string;
}

export interface SlotQuery {
  room: string;
  service: string;
  duration: number;
  date: string;
}

export interface DaysQuery {
  room: string;
  service: string;
  duration: number;
  from: string;
  days: number;
}

export class AvailabilityError extends Error {
  constructor(
    public readonly kind: 'offline' | 'server' | 'rate_limited',
    public readonly status?: number,
  ) {
    super(kind);
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

type FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;

interface Entry<T> {
  at: number;
  value: T;
}

export function createAvailabilityLoader(opts: { fetch?: FetchLike; ttlMs?: number; now?: () => number } = {}) {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const ttlMs = opts.ttlMs ?? 20_000;
  const now = opts.now ?? (() => Date.now());
  const slotCache = new Map<string, Entry<Slot[]>>();
  const dayCache = new Map<string, Entry<DayAvailability[]>>();
  let slotRequest: AbortController | null = null;
  // The ribbon and the calendar load different ranges and must not cancel each other.
  const dayRequests = new Map<string, AbortController>();

  async function getJson<T>(url: string, controller: AbortController): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(url, { signal: controller.signal });
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      throw new AvailabilityError('offline');
    }
    if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (res.status === 429) throw new AvailabilityError('rate_limited', 429);
    if (!res.ok) throw new AvailabilityError('server', res.status);
    return (await res.json()) as T;
  }

  const fresh = <T>(entry: Entry<T> | undefined) => (entry && now() - entry.at < ttlMs ? entry.value : undefined);

  return {
    /** Free start times of one day. Rejects with AbortError when superseded by a newer call. */
    async loadSlots(q: SlotQuery, o: { force?: boolean } = {}): Promise<Slot[]> {
      const key = `${q.room}|${q.service}|${q.duration}|${q.date}`;
      slotRequest?.abort();
      slotRequest = null;
      const cached = o.force ? undefined : fresh(slotCache.get(key));
      if (cached) return cached;
      const controller = (slotRequest = new AbortController());
      const params = new URLSearchParams({ room: q.room, service: q.service, date: q.date, duration: String(q.duration) });
      if (o.force) params.set('_', String(now()));
      const data = await getJson<{ slots: Slot[] }>(`/api/availability?${params}`, controller);
      slotCache.set(key, { at: now(), value: data.slots });
      return data.slots;
    },

    /** Free / full / closed for a run of days (ribbon, calendar month). */
    async loadDays(q: DaysQuery, o: { force?: boolean; channel?: string } = {}): Promise<DayAvailability[]> {
      const key = `${q.room}|${q.service}|${q.duration}|${q.from}|${q.days}`;
      const channel = o.channel ?? 'ribbon';
      dayRequests.get(channel)?.abort();
      dayRequests.delete(channel);
      const cached = o.force ? undefined : fresh(dayCache.get(key));
      if (cached) return cached;
      const controller = new AbortController();
      dayRequests.set(channel, controller);
      const params = new URLSearchParams({ room: q.room, service: q.service, from: q.from, days: String(q.days), duration: String(q.duration) });
      if (o.force) params.set('_', String(now()));
      const data = await getJson<{ days: DayAvailability[] }>(`/api/availability/days?${params}`, controller);
      dayCache.set(key, { at: now(), value: data.days });
      return data.days;
    },

    /** Forget everything (after a booking attempt hit a taken slot). */
    invalidate() {
      slotCache.clear();
      dayCache.clear();
    },

    /** Cancel requests in flight (component unmount). */
    abort() {
      slotRequest?.abort();
      for (const c of dayRequests.values()) c.abort();
      dayRequests.clear();
    },
  };
}

export type AvailabilityLoader = ReturnType<typeof createAvailabilityLoader>;
