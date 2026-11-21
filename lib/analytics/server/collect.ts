import 'server-only';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { touchSchema } from '../attribution';
import { EVENT_NAMES, sanitizeParams } from '../events';

// First-party analytics store (only visitors who allowed "Analytics").

const id = z.string().regex(/^[\w-]{8,64}$/);

export const collectSchema = z.object({
  session: z.object({
    id,
    visitorId: id,
    isNew: z.boolean(),
    touch: touchSchema.nullable().optional(),
    locale: z.enum(['ru', 'kk']).optional(),
    device: z.enum(['mobile', 'tablet', 'desktop']).optional(),
  }),
  events: z
    .array(
      z.object({
        name: z.enum(EVENT_NAMES),
        path: z.string().max(300),
        params: z.record(z.string(), z.unknown()).optional(),
        at: z.string().max(40).optional(),
      }),
    )
    .min(1)
    .max(20),
});
export type CollectPayload = z.infer<typeof collectSchema>;

const BOT_UA = /bot|crawl|spider|slurp|lighthouse|pagespeed|preview|monitor|curl|wget|python|httpclient/i;
const HEADLESS_UA = /headless/i;
/**
 * Crawlers and scripted browsers are not visitors. Local verification runs
 * (APP_ENV=local, E2E) drive a headless browser on purpose, so headless is allowed there.
 */
export function isBot(userAgent: string | null, env: Record<string, string | undefined> = process.env): boolean {
  if (!userAgent || BOT_UA.test(userAgent)) return true;
  return HEADLESS_UA.test(userAgent) && env.APP_ENV !== 'local';
}

export async function storeCollected(db: PrismaClient, payload: CollectPayload, now = new Date()): Promise<number> {
  const { session, events } = payload;
  const touch = session.touch ?? null;
  const pageViews = events.filter((e) => e.name === 'page_view').length;
  await db.analyticsSession.upsert({
    where: { id: session.id },
    create: {
      id: session.id,
      visitorId: session.visitorId,
      isNewVisitor: session.isNew,
      startedAt: now,
      lastSeenAt: now,
      landingPath: (touch?.landingPath ?? events[0].path).split(/[?#]/)[0].slice(0, 200),
      referrerHost: touch?.referrerHost ?? null,
      platform: touch?.platform ?? 'direct',
      channel: touch?.channel ?? 'direct',
      source: touch?.source ?? null,
      medium: touch?.medium ?? null,
      campaign: touch?.campaign ?? null,
      content: touch?.content ?? null,
      term: touch?.term ?? null,
      clickIdType: touch?.clickIdType ?? null,
      locale: session.locale ?? null,
      device: session.device ?? null,
      pageViews,
    },
    // A session id is random; a different visitor reusing it would be a forged request — keep the original owner.
    update: { lastSeenAt: now, pageViews: { increment: pageViews } },
  });
  const rows = events.map((e) => {
    const params = sanitizeParams({ ...e.params, page_path: e.path });
    return {
      sessionId: session.id,
      name: e.name,
      path: params.page_path ?? '/',
      params: params as object,
      value: params.value ?? null,
      createdAt: now,
    };
  });
  await db.analyticsEvent.createMany({ data: rows });
  return rows.length;
}

/** Retention of raw first-party events (default 400 days ≈ 13 months). */
export async function cleanupAnalytics(db: PrismaClient, days: number): Promise<number> {
  const before = new Date(Date.now() - Math.max(30, days) * 86_400_000);
  const { count } = await db.analyticsSession.deleteMany({ where: { lastSeenAt: { lt: before } } });
  return count;
}
