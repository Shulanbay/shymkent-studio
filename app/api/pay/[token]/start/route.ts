import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getAuthSecret } from '@/lib/env';
import { isSameOriginRequest, readJsonBody } from '@/lib/http';
import { log, requestIdOf } from '@/lib/log';
import { CardPaymentError, startCardPayment } from '@/lib/payments/card';
import { verifyPayToken } from '@/lib/payments/epay-core';
import { checkPublicRateLimit } from '@/lib/public/guard';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });

// Starts a card payment for the booking behind the signed link and returns the
// object for the bank's payment page. The amount is computed on the server.
export async function POST(request: NextRequest, props: { params: Promise<{ token: string }> }) {
  if (!isSameOriginRequest(request)) return fail('FORBIDDEN', 403);
  const limit = await checkPublicRateLimit(request, 'payment');
  if (!limit.allowed) return fail('RATE_LIMITED', 429);
  const bookingId = verifyPayToken(getAuthSecret(), (await props.params).token);
  if (!bookingId) return fail('NOT_FOUND', 404);
  const body = (await readJsonBody(request, 1024)) as { lang?: string } | undefined;
  try {
    const started = await startCardPayment(prisma, bookingId, body?.lang === 'kk' ? 'kk' : 'ru');
    return NextResponse.json(started, { headers: noStore });
  } catch (error) {
    if (error instanceof CardPaymentError) return fail(error.code, error.code === 'PROVIDER_UNAVAILABLE' ? 502 : 409);
    log.error('card.start_failed', { requestId: requestIdOf(request.headers), error });
    return fail('SERVER', 500);
  }
}
