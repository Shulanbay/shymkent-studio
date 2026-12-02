import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as collect } from '@/app/api/analytics/collect/route';
import { POST as createBooking } from '@/app/api/bookings/route';
import { POST as createTour } from '@/app/api/tours/route';
import { changeBookingStatus } from '@/lib/admin/bookings';
import { recordPayment, reversePayment } from '@/lib/admin/payments';
import { resolvePeriod } from '@/lib/admin/metrics';
import { inviteStaffUser } from '@/lib/admin/users';
import { logAnalyticsView } from '@/lib/analytics/server/access-log';
import { campaignTable, computeKpis, itemTable, sourceTable } from '@/lib/analytics/server/reports';
import { consumeEmailLogin, requestEmailLogin } from '@/lib/auth/email-login';
import { hasPermission } from '@/lib/auth/permissions';
import { validateSessionToken } from '@/lib/auth/service';
import { processOutbox } from '@/lib/outbox/process';
import { getRecordingTransports } from '@/lib/outbox/transports';
import { bookingBody, nextIp, postJson, tourBody, useFakeIntegrationEnv } from '../support/api';
import { db, resetCatalog, truncateAll } from '../support/db';
import { makeStaff } from '../support/fixtures';

const ANALYTICS_ENV = {
  NEXT_PUBLIC_META_PIXEL_ID: '123456789012345',
  META_CAPI_ACCESS_TOKEN: 'test-meta-token',
  NEXT_PUBLIC_TIKTOK_PIXEL_ID: 'C1234567890ABCDEFGHI',
  TIKTOK_EVENTS_API_ACCESS_TOKEN: 'test-tiktok-token',
  NEXT_PUBLIC_GA4_MEASUREMENT_ID: 'G-ABCDEF1234',
  GA4_API_SECRET: 'test-ga4-secret',
};

const nowIso = () => new Date().toISOString();
const paidTouch = () => ({ at: nowIso(), landingPath: '/pricing', platform: 'meta', channel: 'paid' as const, source: 'instagram', medium: 'paid_social', campaign: 'nov_podcast', clickIdType: 'fbclid' });

function attribution(ads: boolean, extra: Record<string, unknown> = {}) {
  return {
    visitorId: 'visitor-0001',
    sessionId: 'session-0001',
    lastTouch: paidTouch(),
    firstTouch: { ...paidTouch(), at: new Date(Date.now() - 48 * 3600_000).toISOString(), campaign: 'oct_awareness' },
    clickIds: { fbclid: 'IwAR-test-click', gclid: 'Cj0K-test-gclid' },
    browserIds: { fbp: 'fb.1.1763600000000.111', userAgent: 'Mozilla/5.0 Test', gaClientId: '111.222' },
    consent: { analytics: true, advertising: ads },
    eventId: 'evt-booking-0001',
    ...extra,
  };
}

async function book(body: Record<string, unknown>) {
  const res = await createBooking(postJson('/api/bookings', bookingBody(body)));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

beforeAll(async () => {
  useFakeIntegrationEnv();
  Object.assign(process.env, ANALYTICS_ENV);
  await resetCatalog();
});
afterAll(() => {
  for (const k of Object.keys(ANALYTICS_ENV)) delete process.env[k];
});
beforeEach(async () => {
  await truncateAll();
  getRecordingTransports().reset();
});

describe('attribution and server-side conversions of public requests', () => {
  it('saves first/last touch, click ids (with ad consent) and queues de-duplicated conversions', async () => {
    const res = await book({ attribution: attribution(true) });
    expect(res.status).toBe(201);
    expect(res.body.total).toBe(20_000);
    const booking = await db.booking.findFirstOrThrow({ include: { attribution: true } });
    expect(booking.attribution).toMatchObject({
      platform: 'meta',
      channel: 'paid',
      campaign: 'nov_podcast',
      firstCampaign: 'oct_awareness',
      consentAds: true,
      eventId: 'evt-booking-0001',
      clickIds: { fbclid: 'IwAR-test-click', gclid: 'Cj0K-test-gclid' },
    });
    const jobs = await db.integrationJob.findMany({ where: { type: 'marketing.conversion' } });
    // GA4 gets this event from the browser; ad platforms get a server copy.
    expect(jobs.map((j) => (j.payload as { platform: string }).platform).sort()).toEqual(['meta', 'tiktok']);

    await processOutbox(db, { transports: getRecordingTransports() });
    const sent = getRecordingTransports().conversions;
    const meta = JSON.parse(sent.find((r) => r.platform === 'meta')!.body);
    expect(meta.data[0]).toMatchObject({ event_name: 'Schedule', event_id: 'evt-booking-0001', custom_data: { value: 20_000, currency: 'KZT', order_id: 'SS-00001' } });
    // No personal data unless explicitly enabled.
    expect(JSON.stringify(sent)).not.toMatch(/Тест Клиент|7000000001|client@example\.test/);
  });

  it('without advertising consent: no click ids stored, no ad conversions', async () => {
    const res = await book({ attribution: attribution(false) });
    expect(res.status).toBe(201);
    const a = await db.marketingAttribution.findFirstOrThrow();
    expect(a).toMatchObject({ consentAds: false, consentAnalytics: true, clickIds: null, platform: 'meta' });
    expect(a.browserIds).toEqual({ gaClientId: '111.222' });
    expect(await db.integrationJob.count({ where: { type: 'marketing.conversion' } })).toBe(0);
  });

  it('a malformed attribution payload never breaks a booking', async () => {
    const res = await book({ attribution: { visitorId: '<script>', lastTouch: 'x' } });
    expect(res.status).toBe(201);
    expect(await db.marketingAttribution.findFirstOrThrow()).toMatchObject({ platform: 'unknown', consentAds: false });
  });

  it('a repeated submit (same idempotency key) does not duplicate attribution or conversions', async () => {
    const body = bookingBody({ attribution: attribution(true) });
    expect((await createBooking(postJson('/api/bookings', body))).status).toBe(201);
    const again = await createBooking(postJson('/api/bookings', body));
    expect(again.status).toBe(200);
    expect(await db.marketingAttribution.count()).toBe(1);
    expect(await db.integrationJob.count({ where: { type: 'marketing.conversion' } })).toBe(2);
  });

  it('purchase is sent when money arrives (not on CRM confirmation), once per booking; a refunded booking is skipped', async () => {
    await book({ attribution: attribution(true) });
    const booking = await db.booking.findFirstOrThrow();
    const admin = await makeStaff('ADMIN');
    await changeBookingStatus(db, admin, { bookingId: booking.id, status: 'CONFIRMED' });
    const purchaseJobs = (entityId: string) => db.integrationJob.findMany({ where: { type: 'marketing.conversion', entityId, idempotencyKey: { startsWith: 'conversion:purchase' } } });
    // Confirmation alone is not a purchase.
    expect(await purchaseJobs(booking.id)).toHaveLength(0);

    await recordPayment(db, admin, { bookingId: booking.id, amount: 5_000, method: 'KASPI' });
    await recordPayment(db, admin, { bookingId: booking.id, amount: 15_000, method: 'CASH' });
    const jobs = await purchaseJobs(booking.id);
    // One purchase per platform however many payments follow.
    expect(jobs.map((j) => (j.payload as { platform: string }).platform).sort()).toEqual(['ga4', 'meta', 'tiktok']);
    await processOutbox(db, { transports: getRecordingTransports() });
    const sent = getRecordingTransports().conversions;
    const purchase = sent.filter((r) => r.platform === 'meta').map((r) => JSON.parse(r.body).data[0]).find((e) => e.event_name === 'Purchase');
    // Same event_id as the payment page's browser purchase (purchaseEventId).
    expect(purchase).toMatchObject({ event_id: 'purchase-SS-00001', custom_data: { value: 20_000, order_id: 'SS-00001' } });
    const ga4 = JSON.parse(sent.find((r) => r.platform === 'ga4')!.body);
    expect(ga4).toMatchObject({ client_id: '111.222', events: [{ name: 'purchase', params: { transaction_id: 'SS-00001', value: 20_000 } }] });
    expect(sent.find((r) => r.platform === 'tiktok' && r.body.includes('CompletePayment'))).toBeTruthy();

    // Second booking: paid, then the payment is reversed before the queue runs → nothing is sent.
    await book({ time: '15:00', attribution: { ...attribution(true), eventId: 'evt-booking-0002' } });
    const second = await db.booking.findFirstOrThrow({ where: { NOT: { id: booking.id } } });
    const { payment } = await recordPayment(db, admin, { bookingId: second.id, amount: 5_000, method: 'KASPI' });
    await reversePayment(db, admin, { paymentId: payment.id, reason: 'ошибочная запись' });
    getRecordingTransports().reset();
    await processOutbox(db, { transports: getRecordingTransports() });
    const skipped = await purchaseJobs(second.id);
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every((j) => j.status === 'COMPLETED' && j.providerRef === 'skipped: not_paid')).toBe(true);
  });

  it('jobs queued under the old event names are still delivered', async () => {
    await book({ attribution: attribution(true) });
    const booking = await db.booking.findFirstOrThrow();
    await db.integrationJob.deleteMany({ where: { type: 'marketing.conversion' } });
    await db.integrationJob.create({
      data: { type: 'marketing.conversion', entityType: 'Booking', entityId: booking.id, idempotencyKey: `conversion:booking_completed:${booking.id}:meta`, payload: { entityId: booking.id, event: 'booking_completed', platform: 'meta' } },
    });
    await processOutbox(db, { transports: getRecordingTransports() });
    const meta = getRecordingTransports().conversions.find((r) => r.platform === 'meta');
    expect(JSON.parse(meta!.body).data[0]).toMatchObject({ event_name: 'Schedule', event_id: 'evt-booking-0001' });
  });

  it('tour request → Lead on Meta (same event id as the browser)', async () => {
    const res = await createTour(postJson('/api/tours', tourBody({ attribution: { ...attribution(true), eventId: 'evt-tour-0001' } })));
    expect(res.status).toBe(201);
    await processOutbox(db, { transports: getRecordingTransports() });
    const meta = getRecordingTransports().conversions.find((r) => r.platform === 'meta');
    expect(JSON.parse(meta!.body).data[0]).toMatchObject({ event_name: 'Lead', event_id: 'evt-tour-0001', event_source_url: 'http://localhost:3000/kk/studio-tour' });
  });
});

describe('first-party collection', () => {
  const session = (id = 'sess-aaaa-0001') => ({
    id,
    visitorId: 'visitor-aaaa-01',
    isNew: true,
    touch: { at: nowIso(), landingPath: '/pricing', platform: 'google', channel: 'paid', source: 'google', medium: 'cpc', campaign: 'brand', clickIdType: 'gclid' },
    locale: 'ru',
    device: 'mobile',
  });
  const send = (body: unknown, headers: Record<string, string> = {}) => {
    const req = postJson('/api/analytics/collect', body);
    req.headers.set('user-agent', headers['user-agent'] ?? 'Mozilla/5.0 (iPhone)');
    return collect(req);
  };

  it('stores sessions and allow-listed event parameters only', async () => {
    const res = await send({
      session: session(),
      events: [
        { name: 'page_view', path: '/pricing?gclid=abc' },
        { name: 'view_package', path: '/pricing', params: { package_id: 'pro', phone: '+77001234567', button_name: 'call 87001234567' } },
      ],
    });
    expect(res.status).toBe(204);
    const s = await db.analyticsSession.findUniqueOrThrow({ where: { id: 'sess-aaaa-0001' }, include: { events: true } });
    expect(s).toMatchObject({ platform: 'google', channel: 'paid', campaign: 'brand', pageViews: 1, landingPath: '/pricing', device: 'mobile' });
    expect(s.events.map((e) => e.path)).toEqual(['/pricing', '/pricing']);
    expect(JSON.stringify(s.events)).not.toMatch(/7001234567|gclid/);
  });

  it('rejects cross-origin and invalid requests, ignores bots', async () => {
    const cross = postJson('/api/analytics/collect', { session: session(), events: [{ name: 'page_view', path: '/' }] }, { origin: 'https://evil.example' });
    cross.headers.set('user-agent', 'Mozilla/5.0');
    expect((await collect(cross)).status).toBe(403);
    expect((await send({ session: session(), events: [{ name: 'not_an_event', path: '/' }] })).status).toBe(400);
    expect((await send({ session: session('sess-bot-0001'), events: [{ name: 'page_view', path: '/' }] }, { 'user-agent': 'Googlebot/2.1' })).status).toBe(204);
    expect(await db.analyticsSession.count()).toBe(0);
  });
});

describe('KPI dashboard numbers', () => {
  it('computes traffic, funnel, requests, money and campaign economics from real rows', async () => {
    const now = new Date();
    const mk = async (id: string, platform: string, channel: string, campaign: string | null, isNew: boolean, events: string[]) => {
      await db.analyticsSession.create({ data: { id, visitorId: `v-${id}`, isNewVisitor: isNew, landingPath: '/', platform, channel, campaign, startedAt: now, pageViews: 2 } });
      await db.analyticsEvent.createMany({ data: events.map((name) => ({ sessionId: id, name, path: '/', params: name === 'view_package' ? { package_id: 'starter' } : {} })) });
    };
    await mk('s-1', 'meta', 'paid', 'nov_podcast', true, ['page_view', 'view_package', 'begin_booking', 'booking_completed']);
    await mk('s-2', 'meta', 'paid', 'nov_podcast', true, ['page_view', 'view_package', 'booking_started']);
    await mk('s-3', 'google', 'organic_search', null, false, ['page_view']);
    await mk('s-4', 'direct', 'direct', null, true, ['page_view', 'generate_lead']);

    await book({ attribution: attribution(true) });
    const booking = await db.booking.findFirstOrThrow();
    await changeBookingStatus(db, await makeStaff('ADMIN'), { bookingId: booking.id, status: 'CONFIRMED' });
    await db.booking.update({ where: { id: booking.id }, data: { paidAmount: 20_000 } });
    await createTour(postJson('/api/tours', tourBody()));
    const p = resolvePeriod({ period: '30d' });
    await db.adSpend.create({ data: { platform: 'meta', campaign: 'nov_podcast', dateFrom: p.firstDay, dateTo: p.lastDay, amount: 10_000, clicks: 50 } });

    const k = await computeKpis(db, p, {});
    expect(k).toMatchObject({
      visitors: 4,
      sessions: 4,
      newSessions: 3,
      returningSessions: 1,
      pageViews: 8,
      viewedOffer: 2,
      begun: 2,
      completedSessions: 1,
      leadSessions: 1,
      abandoned: 1,
      bookingRequests: 1,
      tourRequests: 1,
      leads: 2,
      confirmed: 1,
      revenue: 20_000,
      confirmedValue: 20_000,
      avgOrderValue: 20_000,
      conversionRate: 50,
      leadToBooking: 50,
      spend: 10_000,
      costPerLead: 5_000,
      costPerBooking: 10_000,
      roas: 2,
    });
    expect(k.avgHoursToRequest).toBeGreaterThan(47);

    const rows = await campaignTable(db, p, {});
    expect(rows.find((r) => r.platform === 'meta' && r.campaign === 'nov_podcast')).toMatchObject({ clicks: 50, sessions: 2, begun: 2, leads: 1, confirmed: 1, spend: 10_000, costPerLead: 10_000, roas: 2 });

    const meta = await computeKpis(db, p, { platform: 'meta' });
    expect(meta).toMatchObject({ sessions: 2, bookingRequests: 1, tourRequests: 0 });
    expect((await sourceTable(db, p, {})).length).toBeGreaterThan(0);
    expect((await itemTable(db, p, {})).find((i) => i.kind === 'pkg' && i.slug === 'starter')).toMatchObject({ views: 2, requests: 1, confirmed: 1 });

    // An empty previous period compares as "no data", never as a division by zero.
    const empty = await computeKpis(db, resolvePeriod({ period: 'custom', from: '2020-01-01', to: '2020-01-31' }), {});
    expect(empty).toMatchObject({ sessions: 0, leads: 0, conversionRate: null, roas: null, costPerLead: null });
  });
});

describe('analytics viewers', () => {
  it('an invited ANALYST signs in by email link and only has analytics access; access is logged', async () => {
    const owner = await makeStaff('OWNER');
    const invited = await inviteStaffUser(db, owner, { name: 'Analyst', email: 'Analyst.One@Example.Test', role: 'ANALYST' });
    expect(invited).toMatchObject({ email: 'analyst.one@example.test', role: 'ANALYST', passwordHash: null });
    await expect(inviteStaffUser(db, owner, { name: 'Again', email: 'analyst.one@example.test', role: 'ANALYST' })).rejects.toThrow(/уже существует/);

    const link = await requestEmailLogin(db, { secret: 'x'.repeat(40), email: 'analyst.one@example.test', clientIp: nextIp() });
    expect(link.status).toBe('sent');
    const session = await consumeEmailLogin(db, { token: link.status === 'sent' ? link.token : '' });
    expect(session.ok).toBe(true);
    const user = await validateSessionToken(db, session.ok ? session.token : '');
    expect(user?.role).toBe('ANALYST');
    expect(hasPermission(user!.role, 'analytics:view')).toBe(true);
    expect(hasPermission(user!.role, 'settings:view')).toBe(false);

    await logAnalyticsView(db, user!, 'dashboard');
    await logAnalyticsView(db, user!, 'dashboard');
    const actions = (await db.activityLog.findMany({ orderBy: { createdAt: 'asc' } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['user.invite', 'auth.email_link.requested', 'auth.login', 'analytics.view']));
    expect(actions.filter((a) => a === 'analytics.view')).toHaveLength(1);
    const meta = JSON.stringify(await db.activityLog.findMany({ select: { metadata: true } }));
    expect(meta).not.toMatch(/token|password/i);
  });
});
