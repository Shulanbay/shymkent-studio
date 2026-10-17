import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { summarizeDays } from '@/lib/availability';
import { loadRoomBusyRange } from '@/lib/bookings/shared';
import { listDates } from '@/lib/booking-dates';
import { prisma } from '@/lib/db';
import { log, requestIdOf } from '@/lib/log';
import { durationOptions } from '@/lib/pricing';
import { checkPublicRateLimit, publicError } from '@/lib/public/guard';
import { availabilityDaysQuerySchema } from '@/lib/public/schemas';
import { normalizeServiceSlug } from '@/lib/services';
import { getWorkingHours } from '@/lib/settings';
import { isValidDateString } from '@/lib/time';

export const dynamic = 'force-dynamic';

// Which of the next days have free time for a room / tariff / duration: one
// request for the whole date ribbon or a calendar month, instead of one per day.
// Returns counts only — never times of other clients' bookings.
export async function GET(request: NextRequest) {
  const limit = await checkPublicRateLimit(request, 'availability');
  if (!limit.allowed) return publicError('RATE_LIMITED', 'ru', { retryAfterSeconds: limit.retryAfterSeconds });

  const parsed = availabilityDaysQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success || !isValidDateString(parsed.data.from)) return publicError('VALIDATION', 'ru');
  const query = parsed.data;

  try {
    const slug = normalizeServiceSlug(query.service);
    const [service, room, hours] = await Promise.all([
      slug ? prisma.service.findUnique({ where: { slug } }) : null,
      prisma.room.findUnique({ where: { slug: query.room } }),
      getWorkingHours(prisma),
    ]);
    if (!service?.active) return publicError('SERVICE_UNAVAILABLE', 'ru');
    if (!room?.active) return publicError('ROOM_UNAVAILABLE', 'ru');
    const durationMinutes = query.duration ?? service.defaultDuration;
    if (!durationOptions(service).includes(durationMinutes)) return publicError('INVALID_DURATION', 'ru');

    const dates = listDates(query.from, query.days);
    const days = summarizeDays(dates, {
      durationMinutes,
      bufferBeforeMinutes: room.bufferBeforeMinutes,
      bufferAfterMinutes: room.bufferAfterMinutes,
      stepMinutes: hours.slotStepMinutes,
      busy: await loadRoomBusyRange(prisma, room.id, dates[0], dates[dates.length - 1]),
      hours,
      now: new Date(),
    });
    return NextResponse.json(
      { timeZone: 'Asia/Almaty', durationMinutes, days },
      { headers: { 'Cache-Control': 'public, max-age=10, stale-while-revalidate=20' } },
    );
  } catch (error) {
    log.error('availability.days_failed', { requestId: requestIdOf(request.headers), error });
    return publicError('SERVER', 'ru');
  }
}
