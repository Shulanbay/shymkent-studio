import { NextResponse } from 'next/server';
import { resolvePeriod } from '@/lib/admin/metrics';
import { logAnalyticsView } from '@/lib/analytics/server/access-log';
import { requireApiPermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatBookingNumber } from '@/lib/public/schemas';
import { utcToZoned } from '@/lib/time';

export const dynamic = 'force-dynamic';

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Confirmed bookings that came from a Google Ads click, in the Google Ads
 * "offline conversions" CSV format (Tools → Conversions → Uploads). Only
 * gclid, time, value and currency — no client data.
 */
export async function GET(request: Request) {
  const auth = await requireApiPermission('analytics:view');
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const period = resolvePeriod(Object.fromEntries(url.searchParams));
  const name = process.env.GOOGLE_ADS_OFFLINE_CONVERSION_NAME?.trim() || 'Confirmed booking';

  const rows = await prisma.$queryRaw<{ id: string; number: number; total: number; gclid: string; confirmedAt: Date }[]>`
    SELECT b."id", b."bookingNumber" AS number, b."totalAmount" AS total, a."clickIds"->>'gclid' AS gclid,
           COALESCE((SELECT MIN(l."createdAt") FROM "ActivityLog" l WHERE l."entityType" = 'Booking' AND l."entityId" = b."id"
                     AND l."action" = 'booking.status' AND l."metadata"->>'to' IN ('CONFIRMED','COMPLETED')), b."updatedAt") AS "confirmedAt"
    FROM "Booking" b JOIN "MarketingAttribution" a ON a."bookingId" = b."id"
    WHERE b."status" IN ('CONFIRMED','COMPLETED') AND a."consentAds" AND a."clickIds"->>'gclid' IS NOT NULL
      AND b."createdAt" >= ${period.from} AND b."createdAt" < ${period.to}
    ORDER BY b."createdAt"`.catch(() => []);

  const lines = ['Parameters:TimeZone=Asia/Almaty', 'Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID'];
  for (const r of rows) {
    const z = utcToZoned(r.confirmedAt);
    lines.push([r.gclid, name, `${z.date} ${z.time}:00`, r.total, 'KZT', formatBookingNumber(r.number)].map(csvCell).join(','));
  }
  await logAnalyticsView(prisma, auth.user, 'export');
  return new NextResponse(`${lines.join('\n')}\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="google-ads-conversions-${period.firstDay}_${period.lastDay}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
