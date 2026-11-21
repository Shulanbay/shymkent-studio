import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { isSameOriginRequest, readJsonBody } from '@/lib/http';
import { log } from '@/lib/log';
import { checkPublicRateLimit } from '@/lib/public/guard';
import { collectSchema, isBot, storeCollected } from '@/lib/analytics/server/collect';

export const dynamic = 'force-dynamic';

const noContent = () => new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

// First-party analytics events from the public site (sent only after the
// visitor allowed "Analytics"). Answers 204 in every normal case, so the
// browser never retries and nothing about the store leaks to the client.
export async function POST(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_FIRST_PARTY_ANALYTICS === 'false') return noContent();
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  if (isBot(request.headers.get('user-agent'))) return noContent();
  const limit = await checkPublicRateLimit(request, 'analytics');
  if (!limit.allowed) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });
  const parsed = collectSchema.safeParse(await readJsonBody(request, 24 * 1024));
  if (!parsed.success) return NextResponse.json({ error: 'VALIDATION' }, { status: 400 });
  try {
    await storeCollected(prisma, parsed.data);
  } catch (error) {
    // e.g. the analytics migration has not been applied yet.
    log.warn('analytics.collect.failed', { error });
  }
  return noContent();
}
