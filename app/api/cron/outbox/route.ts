import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/outbox/cron-auth';
import { prisma } from '@/lib/db';
import { log } from '@/lib/log';
import { MAX_BATCH, cleanupCompletedJobs, processOutbox } from '@/lib/outbox/process';
import { scheduleOutboxProcessing } from '@/lib/outbox/schedule';
import { reconcileRecentCardPayments } from '@/lib/payments/card';
import { cleanupAnalytics } from '@/lib/analytics/server/collect';

export const dynamic = 'force-dynamic';
// One batch (≤ 100 jobs, each with a 15 s network timeout at most) fits comfortably.
export const maxDuration = 60;

const noStore = { 'Cache-Control': 'no-store' };

// Processes due outbox jobs (including stuck PROCESSING jobs after a worker
// crash) and cleans up old completed jobs. Vercel calls it once an hour
// (vercel.json) with `Authorization: Bearer $CRON_SECRET`; without the secret it
// answers 404. New jobs are processed right after the request that creates them,
// so this run only retries failures and sends due reminders. Hourly (not every
// few minutes) lets the Neon database sleep between runs: a database woken every
// 5 minutes never suspends and uses up the free plan's monthly compute quota.
async function handle(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: noStore });
  }
  const requested = Number(request.nextUrl.searchParams.get('limit') ?? 50);
  const limit = Number.isFinite(requested) ? Math.min(Math.max(1, Math.floor(requested)), MAX_BATCH) : 50;
  // Card payments whose bank notification was lost are settled from the bank's status.
  const cards = await reconcileRecentCardPayments(prisma).catch((error) => {
    log.warn('card.cron_reconcile_failed', { error });
    return { checked: 0, jobIds: [] as string[] };
  });
  scheduleOutboxProcessing(cards.jobIds);
  const result = await processOutbox(prisma, { limit });
  if (result.claimed > 0) log.info('outbox.cron.batch', { ...result });
  const cleaned = await cleanupCompletedJobs(prisma, Number(process.env.OUTBOX_RETENTION_DAYS || 30));
  // Housekeeping of other expiring rows.
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
  await cleanupAnalytics(prisma, Number(process.env.ANALYTICS_RETENTION_DAYS || 400)).catch((error) => log.warn('analytics.cleanup_failed', { error }));
  return NextResponse.json({ ...result, cleaned, cardPaymentsChecked: cards.checked }, { headers: noStore });
}

export const GET = handle;
export const POST = handle;
