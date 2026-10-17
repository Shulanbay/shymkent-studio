import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PayContent } from '@/components/pay/PayContent';
import { prisma } from '@/lib/db';
import { getAuthSecret } from '@/lib/env';
import { verifyPayToken } from '@/lib/payments/epay-core';
import { getEpayConfig } from '@/lib/payments/epay';
import { formatBookingNumber } from '@/lib/public/schemas';
import { utcToZoned } from '@/lib/time';

// Payment page behind the signed link the studio sends to the client.
// Never indexed or cached; shows no phone, email or other personal data.
export const dynamic = 'force-dynamic';
// Tokens are not known at build time (the language layout pre-renders only known pages).
export const dynamicParams = true;

export const metadata: Metadata = {
  title: 'Оплата бронирования | SHYMKENT STUDIO',
  robots: { index: false, follow: false },
};

export default async function PayPage(props: { params: Promise<{ token: string }>; searchParams: Promise<{ result?: string }> }) {
  const { token } = await props.params;
  const { result } = await props.searchParams;
  const bookingId = verifyPayToken(getAuthSecret(), token);
  if (!bookingId) notFound();
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { service: { select: { nameRu: true, nameKk: true } }, room: { select: { nameRu: true, nameKk: true } } },
  });
  if (!booking) notFound();
  const start = utcToZoned(booking.startAt);
  const end = utcToZoned(booking.endAt);
  const cancelled = ['CANCELLED', 'NO_SHOW'].includes(booking.status);
  return (
    <div className="min-h-screen bg-bg-light">
      <div className="container-max py-12 md:py-20">
        <PayContent
          token={token}
          returnResult={result === 'success' || result === 'failure' ? result : null}
          configured={Boolean(getEpayConfig())}
          booking={{
            number: formatBookingNumber(booking.bookingNumber),
            service: { ru: booking.service.nameRu, kk: booking.service.nameKk },
            room: { ru: booking.room.nameRu, kk: booking.room.nameKk },
            date: start.date,
            time: `${start.time}–${end.time}`,
            total: booking.totalAmount,
            paid: booking.paidAmount,
            cancelled,
          }}
        />
      </div>
    </div>
  );
}
