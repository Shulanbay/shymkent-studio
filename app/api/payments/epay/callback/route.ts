import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { log, requestIdOf } from '@/lib/log';
import { scheduleOutboxProcessing } from '@/lib/outbox/schedule';
import { handleEpayCallback } from '@/lib/payments/card';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

async function readBody(request: NextRequest): Promise<unknown> {
  const text = (await request.text()).slice(0, 16 * 1024);
  try {
    return JSON.parse(text);
  } catch {
    return Object.fromEntries(new URLSearchParams(text));
  }
}

// Halyk ePay postLink / failurePostLink (server-to-server, no browser Origin).
// The body is never trusted: the per-payment secret is checked and the status
// is re-read from ePay before anything is recorded. Repeated deliveries are safe.
export async function POST(request: NextRequest) {
  try {
    const { result, jobIds } = await handleEpayCallback(prisma, await readBody(request));
    scheduleOutboxProcessing(jobIds);
    if (result === 'forbidden') return NextResponse.json({ ok: false }, { status: 403, headers: noStore });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (error) {
    // 5xx lets the bank retry; the cron reconciliation is the second safety net.
    log.error('card.callback_failed', { requestId: requestIdOf(request.headers), error });
    return NextResponse.json({ ok: false }, { status: 500, headers: noStore });
  }
}
