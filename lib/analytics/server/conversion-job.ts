import 'server-only';
import type { IntegrationJob, PrismaClient } from '@prisma/client';
import { getSiteUrl } from '@/lib/env';
import { formatBookingNumber, formatTourNumber } from '@/lib/public/schemas';
import type { Transports } from '@/lib/outbox/transports';
import { SERVER_PLATFORMS, type ServerPlatform } from '../config';
import { getServerAnalyticsConfig } from '@/lib/marketing/tracking-store';
import { LEGACY_SERVER_EVENTS, SERVER_EVENT_NAMES, purchaseEventId, type ServerEventName } from '../events';
import { buildConversionRequest, hashEmail, hashPhone, skipReason, type ServerConversion } from './conversions';

// Outbox handler for 'marketing.conversion' jobs. It re-reads the booking /
// tour and its attribution when it runs, so a conversion is never sent for a
// visitor who did not allow advertising, or for a purchase whose money was refunded.

function localized(path: string, locale: 'RU' | 'KK') {
  return `${getSiteUrl()}${locale === 'KK' ? `/kk${path}` : path}`;
}

export async function loadConversion(db: PrismaClient, job: Pick<IntegrationJob, 'entityType' | 'entityId'>, event: ServerEventName): Promise<ServerConversion | string> {
  const config = await getServerAnalyticsConfig();
  if (job.entityType === 'Booking') {
    const b = await db.booking.findUnique({
      where: { id: job.entityId },
      include: { attribution: true, service: true, client: { select: { email: true, normalizedPhone: true } } },
    });
    if (!b) return 'booking_not_found';
    if (!b.attribution) return 'no_attribution';
    const number = formatBookingNumber(b.bookingNumber);
    let paidAt: Date | null = null;
    if (event === 'purchase') {
      if (b.paidAmount <= 0) return 'not_paid';
      const first = await db.payment.findFirst({ where: { bookingId: b.id, kind: 'PAYMENT', status: 'PAID' }, orderBy: { paidAt: 'asc' }, select: { paidAt: true } });
      paidAt = first?.paidAt ?? new Date();
    }
    const a = b.attribution;
    return {
      event,
      // purchase: the same id as the payment page's browser event (purchaseEventId), so each platform counts it once.
      eventId: event === 'purchase' ? purchaseEventId(number) : (a.eventId ?? `booking-${b.id}`),
      eventTime: paidAt ?? b.createdAt,
      sourceUrl: localized('/book', b.locale),
      value: b.totalAmount,
      currency: 'KZT',
      orderId: number,
      contentId: b.service.slug,
      contentName: b.service.nameRu,
      clickIds: (a.clickIds ?? {}) as Record<string, string>,
      browserIds: (a.browserIds ?? {}) as ServerConversion['browserIds'],
      ...(config.sendHashedUserData ? { hashedEmail: hashEmail(b.client.email), hashedPhone: hashPhone(b.client.normalizedPhone) } : {}),
      consentAnalytics: a.consentAnalytics,
      consentAds: a.consentAds,
    };
  }
  if (job.entityType === 'Lead') {
    const l = await db.lead.findUnique({ where: { id: job.entityId }, include: { attribution: true, client: { select: { email: true, normalizedPhone: true, locale: true } } } });
    if (!l) return 'lead_not_found';
    if (!l.attribution) return 'no_attribution';
    const a = l.attribution;
    const path = a.landingSlug ? `/${a.landingSlug}` : '/';
    return {
      event,
      eventId: a.eventId ?? `lead-${l.id}`,
      eventTime: l.createdAt,
      sourceUrl: localized(path, l.client.locale),
      currency: 'KZT',
      orderId: `L-${l.id.slice(-8)}`,
      clickIds: (a.clickIds ?? {}) as Record<string, string>,
      browserIds: (a.browserIds ?? {}) as ServerConversion['browserIds'],
      ...(config.sendHashedUserData ? { hashedEmail: hashEmail(l.client.email), hashedPhone: hashPhone(l.client.normalizedPhone) } : {}),
      consentAnalytics: a.consentAnalytics,
      consentAds: a.consentAds,
    };
  }
  const t = await db.tourRequest.findUnique({ where: { id: job.entityId }, include: { attribution: true, client: { select: { email: true, normalizedPhone: true } } } });
  if (!t) return 'tour_not_found';
  if (!t.attribution) return 'no_attribution';
  const a = t.attribution;
  return {
    event,
    eventId: a.eventId ?? `tour-${t.id}`,
    eventTime: t.createdAt,
    sourceUrl: localized('/studio-tour', t.locale),
    currency: 'KZT',
    orderId: formatTourNumber(t.requestNumber),
    clickIds: (a.clickIds ?? {}) as Record<string, string>,
    browserIds: (a.browserIds ?? {}) as ServerConversion['browserIds'],
    ...(config.sendHashedUserData ? { hashedEmail: hashEmail(t.client.email), hashedPhone: hashPhone(t.client.normalizedPhone) } : {}),
    consentAnalytics: a.consentAnalytics,
    consentAds: a.consentAds,
  };
}

export async function handleConversionJob(db: PrismaClient, job: IntegrationJob, t: Transports): Promise<string> {
  const payload = (job.payload ?? {}) as { event?: string; platform?: string };
  const event = (LEGACY_SERVER_EVENTS[payload.event ?? ''] ?? payload.event) as ServerEventName;
  const platform = payload.platform as ServerPlatform;
  if (!(SERVER_EVENT_NAMES as readonly string[]).includes(event) || !SERVER_PLATFORMS.includes(platform)) return 'skipped: invalid_payload';
  const conversion = await loadConversion(db, job, event);
  if (typeof conversion === 'string') return `skipped: ${conversion}`;
  const config = await getServerAnalyticsConfig();
  const reason = skipReason(platform, conversion, config);
  if (reason) return `skipped: ${reason}`;
  return t.sendConversion(buildConversionRequest(platform, conversion, config));
}
