import 'server-only';
import type { PrismaClient } from '@prisma/client';
import { safeEqual } from '@/lib/auth/tokens';
import { STUDIO_TZ } from '@/lib/time';

// Read-only feed for Film Me AI Office (the owner's local dashboard for all
// studios). GET /api/office/v1/snapshot with `Authorization: Bearer
// $OFFICE_API_TOKEN` returns recent clients, open deals (leads), payments and
// upcoming bookings. It never writes, and it leaves out contact details (phone,
// email), internal notes and payment links: the office only needs names,
// statuses, amounts and times. Times are ISO instants (UTC); the office converts
// them to its own time zone and can show the studio's local time (Asia/Almaty).

export const OFFICE_FEED_VERSION = 1;
const LIST_LIMIT = 25;
const DAY_MS = 86_400_000;

/** Constant-time check of "Authorization: Bearer <OFFICE_API_TOKEN>". Off when the token is missing or shorter than 32 characters. */
export function isAuthorizedOffice(header: string | null, token: string | undefined): boolean {
  if (!token || token.length < 32 || !header) return false;
  return safeEqual(header, `Bearer ${token}`);
}

export const bookingCode = (n: number) => `SS-${String(n).padStart(6, '0')}`;

const ACTIVE_BOOKING = ['REQUESTED', 'CONTACTED', 'PENDING_PAYMENT', 'CONFIRMED'] as const;
const OPEN_LEAD = ['NEW', 'CONTACTED', 'TOUR_SCHEDULED', 'OFFER_SENT'] as const;

export async function buildOfficeSnapshot(db: PrismaClient, now = new Date()) {
  const since30 = new Date(now.getTime() - 30 * DAY_MS);
  const until14 = new Date(now.getTime() + 14 * DAY_MS);

  const [clientsTotal, newClients30d, openLeadAgg, upcoming14d, revenueRows, outstandingRows, clients, leads, payments, bookings] = await Promise.all([
    db.client.count(),
    db.client.count({ where: { createdAt: { gte: since30 } } }),
    db.lead.aggregate({ where: { status: { in: [...OPEN_LEAD] } }, _count: { _all: true }, _sum: { expectedAmount: true } }),
    db.booking.count({ where: { status: { in: [...ACTIVE_BOOKING] }, startAt: { gte: now, lt: until14 } } }),
    db.$queryRaw<{ net: bigint | null }[]>`
      SELECT SUM("signedAmount") AS net FROM "Payment"
      WHERE "status" = 'PAID' AND "paidAt" >= ${since30} AND "paidAt" < ${now}`,
    db.$queryRaw<{ outstanding: bigint | null }[]>`
      SELECT SUM("totalAmount" - "paidAmount") AS outstanding FROM "Booking"
      WHERE "status" IN ('REQUESTED','CONTACTED','PENDING_PAYMENT','CONFIRMED','COMPLETED')
        AND "paymentStatus" IN ('UNPAID','PARTIALLY_PAID')`,
    db.client.findMany({
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
      select: { id: true, name: true, company: true, source: true, createdAt: true, _count: { select: { bookings: true } } },
    }),
    db.lead.findMany({
      where: { status: { in: [...OPEN_LEAD] } },
      orderBy: [{ nextContactAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: LIST_LIMIT,
      select: {
        id: true, title: true, status: true, source: true, contactMethod: true, expectedAmount: true, nextContactAt: true, createdAt: true,
        client: { select: { name: true } },
      },
    }),
    db.payment.findMany({
      where: { status: 'PAID' },
      orderBy: { paidAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true, kind: true, amount: true, signedAmount: true, method: true, paidAt: true,
        booking: { select: { bookingNumber: true, client: { select: { name: true } }, service: { select: { nameRu: true } } } },
      },
    }),
    db.booking.findMany({
      where: { status: { in: [...ACTIVE_BOOKING] }, endAt: { gte: now } },
      orderBy: { startAt: 'asc' },
      take: LIST_LIMIT,
      select: {
        id: true, bookingNumber: true, startAt: true, endAt: true, status: true, paymentStatus: true, totalAmount: true, paidAmount: true, participants: true,
        client: { select: { name: true } },
        room: { select: { nameRu: true } },
        service: { select: { nameRu: true } },
      },
    }),
  ]);

  return {
    version: OFFICE_FEED_VERSION,
    studio: { id: 'shymkent', name: 'Shymkent Studio', timezone: STUDIO_TZ, currency: 'KZT' as const },
    generatedAt: now.toISOString(),
    summary: {
      clientsTotal,
      newClients30d,
      openDeals: openLeadAgg._count._all,
      openDealsAmount: openLeadAgg._sum.expectedAmount ?? 0,
      upcomingBookings14d: upcoming14d,
      revenue30d: Number(revenueRows[0]?.net ?? 0),
      outstanding: Number(outstandingRows[0]?.outstanding ?? 0),
    },
    clients: clients.map((c) => ({
      id: c.id, name: c.name, company: c.company, source: c.source, createdAt: c.createdAt.toISOString(), bookingsCount: c._count.bookings,
    })),
    deals: leads.map((l) => ({
      id: l.id, title: l.title, clientName: l.client.name, status: l.status, source: l.source ?? l.contactMethod,
      expectedAmount: l.expectedAmount, nextContactAt: l.nextContactAt?.toISOString() ?? null, createdAt: l.createdAt.toISOString(),
    })),
    payments: payments.map((p) => ({
      id: p.id, kind: p.kind, amount: p.signedAmount, method: p.method, paidAt: p.paidAt?.toISOString() ?? null,
      bookingCode: bookingCode(p.booking.bookingNumber), clientName: p.booking.client.name, service: p.booking.service.nameRu,
    })),
    bookings: bookings.map((b) => ({
      id: b.id, code: bookingCode(b.bookingNumber), clientName: b.client.name, room: b.room.nameRu, service: b.service.nameRu,
      startAt: b.startAt.toISOString(), endAt: b.endAt.toISOString(), status: b.status, paymentStatus: b.paymentStatus,
      totalAmount: b.totalAmount, paidAmount: b.paidAmount, participants: b.participants,
    })),
  };
}

export type OfficeSnapshot = Awaited<ReturnType<typeof buildOfficeSnapshot>>;
