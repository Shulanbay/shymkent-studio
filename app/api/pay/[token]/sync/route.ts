import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getAuthSecret } from '@/lib/env';
import { isSameOriginRequest } from '@/lib/http';
import { log, requestIdOf } from '@/lib/log';
import { scheduleOutboxProcessing } from '@/lib/outbox/schedule';
import { reconcileBookingCardPayments } from '@/lib/payments/card';
import { verifyPayToken } from '@/lib/payments/epay-core';
import { checkPublicRateLimit } from '@/lib/public/guard';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

// Called when the visitor returns from the bank page: re-reads the status from
// ePay (in case the bank's notification is late or lost) and reports the balance.
export async function POST(request: NextRequest, props: { params: Promise<{ token: string }> }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403, headers: noStore });
  const limit = await checkPublicRateLimit(request, 'payment');
  if (!limit.allowed) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429, headers: noStore });
  const bookingId = verifyPayToken(getAuthSecret(), (await props.params).token);
  if (!bookingId) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404, headers: noStore });
  try {
    const { jobIds } = await reconcileBookingCardPayments(prisma, bookingId);
    scheduleOutboxProcessing(jobIds);
  } catch (error) {
    log.warn('card.sync_failed', { requestId: requestIdOf(request.headers), error });
  }
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, select: { totalAmount: true, paidAmount: true, paymentStatus: true } });
  if (!booking) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404, headers: noStore });
  const pending = await prisma.payment.count({ where: { bookingId, method: 'CARD', status: 'PENDING' } });
  return NextResponse.json(
    { paymentStatus: booking.paymentStatus, due: Math.max(0, booking.totalAmount - booking.paidAmount), pending: pending > 0 },
    { headers: noStore },
  );
}
