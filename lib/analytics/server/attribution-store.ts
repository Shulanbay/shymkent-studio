import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { AttributionPayload } from '../attribution';
import { enabledServerPlatforms, type ServerAnalyticsConfig, type ServerPlatform } from '../config';
import { getServerAnalyticsConfig } from '@/lib/marketing/tracking-store';
import type { ServerEventName } from '../events';
import { enqueueJobs, type JobSpec } from '@/lib/outbox/jobs';
import { log } from '@/lib/log';

type Db = PrismaClient | Prisma.TransactionClient;
type Target = { bookingId: string } | { tourRequestId: string } | { leadId: string };

/** Ad platforms that receive server-side copies of browser conversions (GA4 gets them from the browser). */
const AD_PLATFORMS: ServerPlatform[] = ['meta', 'tiktok', 'reddit', 'pinterest', 'x'];

/**
 * Stores where a request came from. Click ids and browser ids are kept only
 * when the visitor allowed advertising; the GA client id with analytics or advertising.
 */
export function attributionData(target: Target, payload: AttributionPayload | undefined): Prisma.MarketingAttributionUncheckedCreateInput {
  const analytics = Boolean(payload?.consent?.analytics);
  const ads = Boolean(payload?.consent?.advertising);
  const last = payload?.lastTouch;
  const first = analytics ? payload?.firstTouch : undefined;
  const b = payload?.browserIds;
  const browserIds: Record<string, string> = {};
  if (b?.gaClientId && (analytics || ads)) browserIds.gaClientId = b.gaClientId;
  if (ads) {
    if (b?.fbp) browserIds.fbp = b.fbp;
    if (b?.fbc) browserIds.fbc = b.fbc;
    if (b?.ttp) browserIds.ttp = b.ttp;
    if (b?.userAgent) browserIds.userAgent = b.userAgent;
  }
  return {
    ...target,
    visitorId: analytics ? (payload?.visitorId ?? null) : null,
    sessionId: analytics ? (payload?.sessionId ?? null) : null,
    platform: last?.platform ?? 'unknown',
    channel: last?.channel ?? 'unknown',
    source: last?.source ?? null,
    medium: last?.medium ?? null,
    campaign: last?.campaign ?? null,
    content: last?.content ?? null,
    term: last?.term ?? null,
    landingPath: last?.landingPath ?? null,
    landingSlug: payload?.landingSlug ?? null,
    referrerHost: last?.referrerHost ?? null,
    firstPlatform: first?.platform ?? null,
    firstChannel: first?.channel ?? null,
    firstSource: first?.source ?? null,
    firstMedium: first?.medium ?? null,
    firstCampaign: first?.campaign ?? null,
    firstLandingPath: first?.landingPath ?? null,
    firstTouchAt: first ? new Date(first.at) : null,
    clickIds: ads && payload?.clickIds && Object.keys(payload.clickIds).length ? payload.clickIds : undefined,
    browserIds: Object.keys(browserIds).length ? browserIds : undefined,
    consentAnalytics: analytics,
    consentAds: ads,
    eventId: payload?.eventId ?? null,
  };
}

export function conversionJobs(
  event: ServerEventName,
  target: { entityType: 'Booking' | 'TourRequest' | 'Lead'; entityId: string },
  platforms: ServerPlatform[],
): JobSpec[] {
  return platforms.map((platform) => ({
    type: 'marketing.conversion' as const,
    entityType: target.entityType,
    entityId: target.entityId,
    idempotencyKey: `conversion:${event}:${target.entityId}:${platform}`,
    payload: { event, platform },
  }));
}

/**
 * After a public request is saved: records its attribution and queues the
 * server-side copies of the browser conversion. Best effort — a failure here
 * is logged and never turns a saved booking into an error.
 */
export async function recordRequestAttribution(
  db: PrismaClient,
  target: Target,
  payload: AttributionPayload | undefined,
  configArg?: ServerAnalyticsConfig,
): Promise<string[]> {
  try {
    const config = configArg ?? (await getServerAnalyticsConfig());
    return await db.$transaction(async (tx) => {
      await tx.marketingAttribution.create({ data: attributionData(target, payload) });
      if (!payload?.consent?.advertising || !payload.eventId) return [];
      const platforms = enabledServerPlatforms(config).filter((p) => AD_PLATFORMS.includes(p));
      const entity =
        'bookingId' in target
          ? { entityType: 'Booking' as const, entityId: target.bookingId }
          : 'tourRequestId' in target
            ? { entityType: 'TourRequest' as const, entityId: target.tourRequestId }
            : { entityType: 'Lead' as const, entityId: target.leadId };
      return enqueueJobs(tx, conversionJobs(entity.entityType === 'Booking' ? 'booking_request_submitted' : 'generate_lead', entity, platforms));
    });
  } catch (error) {
    log.warn('analytics.attribution.save_failed', { error });
    return [];
  }
}

/**
 * The studio received money for a booking (card via Halyk ePay, or Kaspi / cash recorded in the CRM)
 * → server-side purchase (GA4 Measurement Protocol, Meta Purchase, TikTok CompletePayment, …).
 * Call it inside the payment transaction; the idempotency key sends it once per booking however
 * many payments follow, and the job re-checks at send time that the booking is still paid.
 */
export async function enqueuePurchase(db: Db, bookingId: string, configArg?: ServerAnalyticsConfig): Promise<string[]> {
  const booking = await db.booking.findUnique({ where: { id: bookingId }, select: { paidAmount: true } });
  if (!booking || booking.paidAmount <= 0) return [];
  const platforms = enabledServerPlatforms(configArg ?? (await getServerAnalyticsConfig()));
  if (!platforms.length) return [];
  return enqueueJobs(db, conversionJobs('purchase', { entityType: 'Booking', entityId: bookingId }, platforms));
}
