import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { POST as createLead } from '@/app/api/landing-leads/route';
import { RuleError } from '@/lib/admin/errors';
import { resolvePeriod } from '@/lib/admin/metrics';
import { buttonTable, landingTable, pageTable, visitorJourney, visitorList } from '@/lib/analytics/server/reports-detail';
import { createLanding, deleteLanding, duplicateLanding, updateLanding, toView } from '@/lib/landing/store';
import { SETTING_KEY_TRACKING_SECRETS } from '@/lib/marketing/tracking';
import { getServerAnalyticsConfig, getTrackingSettings, invalidateTrackingCache, saveTrackingSecret, saveTrackingSettings, secretStatus } from '@/lib/marketing/tracking-store';
import { processOutbox } from '@/lib/outbox/process';
import { getRecordingTransports } from '@/lib/outbox/transports';
import { postJson, useFakeIntegrationEnv } from '../support/api';
import { db, truncateAll } from '../support/db';
import { makeStaff } from '../support/fixtures';

const ENV = { NEXT_PUBLIC_META_PIXEL_ID: '123456789012345', META_CAPI_ACCESS_TOKEN: 'test-meta-token' };

beforeAll(() => {
  useFakeIntegrationEnv();
  Object.assign(process.env, ENV);
});
afterAll(() => {
  for (const k of Object.keys(ENV)) delete process.env[k];
});
beforeEach(async () => {
  await truncateAll();
  invalidateTrackingCache();
  getRecordingTransports().reset();
});

async function publishedLanding(slug = 'podcast-promo') {
  const marketer = await makeStaff('MARKETER');
  const row = await createLanding(db, marketer.id, { title: 'Подкаст-промо', slug, locale: 'ru' });
  const v = toView(row);
  await updateLanding(db, marketer.id, row.id, { ...v, isPublished: true });
  return { marketer, row };
}

const leadBody = (overrides: Record<string, unknown> = {}) => ({
  slug: 'podcast-promo',
  name: 'Асель',
  phone: '+7 701 555 12 34',
  email: 'asel@example.test',
  comment: 'Хотим записать 4 выпуска',
  agreePrivacy: true,
  locale: 'ru',
  idempotencyKey: randomUUID(),
  attribution: {
    visitorId: 'visitor-land-0001',
    sessionId: 'session-land-0001',
    lastTouch: { at: new Date().toISOString(), landingPath: '/podcast-promo', platform: 'meta', channel: 'paid', source: 'instagram', medium: 'paid_social', campaign: 'nov_landing', clickIdType: 'fbclid' },
    clickIds: { fbclid: 'IwAR-landing-click', oppref: 'opp-12345' },
    browserIds: { fbp: 'fb.1.1763600000000.222', userAgent: 'Mozilla/5.0 Test' },
    consent: { analytics: true, advertising: true },
    eventId: 'evt-landing-0001',
  },
  ...overrides,
});

describe('landing pages: create, publish, duplicate, delete', () => {
  it('starter page, unique address, reserved addresses refused, every change logged', async () => {
    const marketer = await makeStaff('MARKETER');
    const row = await createLanding(db, marketer.id, { title: 'Промо', slug: 'promo', locale: 'kk' });
    const v = toView(row);
    expect(v.isPublished).toBe(false);
    expect(v.blocks.map((b) => b.type)).toEqual(['hero', 'packages', 'rooms', 'gallery', 'faq', 'form']);

    await expect(createLanding(db, marketer.id, { title: 'Ещё', slug: 'promo' })).rejects.toMatchObject({ key: 'rule.slugInUse' });
    await expect(createLanding(db, marketer.id, { title: 'Админка', slug: 'admin' })).rejects.toBeInstanceOf(ZodError);

    await updateLanding(db, marketer.id, row.id, { ...v, isPublished: true });
    const dupIds = v.blocks.map((b) => (b.type === 'hero' ? { ...b, ctas: [...b.ctas, { ...b.ctas[0] }] } : b));
    await expect(updateLanding(db, marketer.id, row.id, { ...v, blocks: dupIds })).rejects.toBeInstanceOf(RuleError);

    const copy = await duplicateLanding(db, marketer.id, row.id);
    expect(copy).toMatchObject({ slug: 'promo-2', isPublished: false, locale: 'kk' });
    await deleteLanding(db, marketer.id, copy.id);
    expect(await db.landingPage.count()).toBe(1);

    const actions = (await db.activityLog.findMany({ where: { entityType: 'LandingPage' }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);
    expect(actions).toEqual(['landing.create', 'landing.publish', 'landing.create', 'landing.delete']);
  });
});

describe('landing form → CRM lead', () => {
  it('only published pages accept requests', async () => {
    const marketer = await makeStaff('MARKETER');
    await createLanding(db, marketer.id, { title: 'Черновик', slug: 'podcast-promo' });
    const res = await createLead(postJson('/api/landing-leads', leadBody()));
    expect(res.status).toBe(422);
    expect(await db.lead.count()).toBe(0);
  });

  it('saves the lead with attribution, queues the admin email and the ad conversion, ignores a double submit', async () => {
    await publishedLanding();
    const body = leadBody();
    const res = await createLead(postJson('/api/landing-leads', body));
    expect(res.status).toBe(201);

    const lead = await db.lead.findFirstOrThrow({ include: { client: true, attribution: true } });
    expect(lead).toMatchObject({ source: 'landing', contactMethod: 'form', status: 'NEW' });
    expect(lead.client).toMatchObject({ name: 'Асель', normalizedPhone: '+77015551234' });
    expect(lead.attribution).toMatchObject({ landingSlug: 'podcast-promo', platform: 'meta', campaign: 'nov_landing', consentAds: true, clickIds: { fbclid: 'IwAR-landing-click', oppref: 'opp-12345' } });

    const jobs = await db.integrationJob.findMany();
    expect(jobs.map((j) => j.type).sort()).toEqual(['lead.admin_email', 'marketing.conversion']);

    const again = await createLead(postJson('/api/landing-leads', body));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ duplicate: true });
    expect(await db.lead.count()).toBe(1);

    await processOutbox(db, { transports: getRecordingTransports() });
    const t = getRecordingTransports();
    expect(t.emails.map((e) => e.to)).toEqual(['admin@example.test']);
    expect(t.emails[0].text).toContain('Подкаст-промо');
    const meta = t.conversions.find((c) => c.platform === 'meta')!;
    const ev = JSON.parse(meta.body).data[0];
    expect(ev).toMatchObject({ event_name: 'Lead', event_id: 'evt-landing-0001' });
    // Pixels never get contact data in clear text.
    expect(meta.body).not.toMatch(/asel@example|7015551234|Асель/);
  });

  it('without advertising consent: no click ids, no ad conversion', async () => {
    await publishedLanding();
    const body = leadBody();
    const res = await createLead(postJson('/api/landing-leads', { ...body, attribution: { ...body.attribution, consent: { analytics: true, advertising: false } } }));
    expect(res.status).toBe(201);
    const a = await db.marketingAttribution.findFirstOrThrow();
    expect(a.clickIds).toBeNull();
    expect(await db.integrationJob.count({ where: { type: 'marketing.conversion' } })).toBe(0);
  });
});

describe('Пиксели и коды: stored in the CRM', () => {
  it('ids override the environment; tokens are encrypted, write-only and never logged', async () => {
    const marketer = await makeStaff('MARKETER');
    await saveTrackingSettings(db, marketer.id, { pinterestTagId: '2612345678901', metaPixelId: '999999999999999' });
    await saveTrackingSecret(db, marketer.id, 'PINTEREST_CONVERSIONS_ACCESS_TOKEN', 'pina_very_secret_token');
    await saveTrackingSecret(db, marketer.id, 'PINTEREST_AD_ACCOUNT_ID', '549755885175');
    invalidateTrackingCache();

    expect((await getTrackingSettings(db)).metaPixelId).toBe('999999999999999');
    const srv = await getServerAnalyticsConfig(db);
    expect(srv.pinterest).toEqual({ adAccountId: '549755885175', accessToken: 'pina_very_secret_token' });
    expect(srv.meta?.pixelId).toBe('999999999999999');

    const raw = await db.setting.findUniqueOrThrow({ where: { key: SETTING_KEY_TRACKING_SECRETS } });
    expect(JSON.stringify(raw.value)).not.toContain('pina_very_secret_token');
    const status = await secretStatus(db);
    expect(status.PINTEREST_CONVERSIONS_ACCESS_TOKEN).toBe('crm');
    expect(status.META_CAPI_ACCESS_TOKEN).toBe('env');
    expect(status.TIKTOK_EVENTS_API_ACCESS_TOKEN).toBeNull();

    const logs = await db.activityLog.findMany({ where: { action: { startsWith: 'marketing.' } } });
    expect(logs.map((l) => l.action).sort()).toEqual(['marketing.secret.set', 'marketing.secret.set', 'marketing.tracking.update']);
    expect(JSON.stringify(logs)).not.toContain('pina_very_secret_token');

    await saveTrackingSecret(db, marketer.id, 'PINTEREST_CONVERSIONS_ACCESS_TOKEN', null);
    invalidateTrackingCache();
    expect((await getServerAnalyticsConfig(db)).pinterest).toBeNull();
  });
});

describe('button, page, visitor and landing reports', () => {
  it('computes CTR, reading depth, exits and the landing funnel from real rows', async () => {
    await publishedLanding();
    const now = new Date();
    const session = async (id: string, visitorId: string, landingPath: string, events: { name: string; path: string; params?: Record<string, unknown> }[]) => {
      await db.analyticsSession.create({ data: { id, visitorId, isNewVisitor: true, landingPath, platform: 'meta', channel: 'paid', campaign: 'nov_landing', startedAt: now, pageViews: 1, device: 'mobile' } });
      for (const [i, e] of events.entries()) {
        await db.analyticsEvent.create({ data: { sessionId: id, name: e.name, path: e.path, params: (e.params ?? {}) as object, createdAt: new Date(now.getTime() + i * 1000) } });
      }
    };
    const seen = { name: 'cta_impression', path: '/podcast-promo', params: { button_id: 'hero-book', button_name: 'Записаться' } };
    const click = { name: 'click_cta', path: '/podcast-promo', params: { button_id: 'hero-book', button_name: 'Записаться' } };
    // 4 visits see the button, 1 clicks it twice → CTR 25 %.
    await session('s-land-1', 'v-1', '/podcast-promo', [{ name: 'page_view', path: '/podcast-promo' }, seen, click, click, { name: 'page_engagement', path: '/podcast-promo', params: { engaged_seconds: 90, percent_scrolled: 100 } }, { name: 'generate_lead', path: '/podcast-promo' }]);
    await session('s-land-2', 'v-2', '/podcast-promo', [{ name: 'page_view', path: '/podcast-promo' }, seen, { name: 'page_engagement', path: '/podcast-promo', params: { engaged_seconds: 10, percent_scrolled: 30 } }]);
    await session('s-land-3', 'v-3', '/podcast-promo', [{ name: 'page_view', path: '/podcast-promo' }, seen, { name: 'page_view', path: '/pricing' }]);
    await session('s-land-4', 'v-4', '/podcast-promo', [{ name: 'page_view', path: '/podcast-promo' }, seen]);
    await createLead(postJson('/api/landing-leads', leadBody({ attribution: { ...leadBody().attribution, visitorId: 'v-1', sessionId: 's-land-1' } })));

    const p = resolvePeriod({ period: '7d' });
    const [btn] = await buttonTable(db, p, {});
    expect(btn).toMatchObject({ buttonId: 'hero-book', path: '/podcast-promo', seenSessions: 4, impressions: 4, clicks: 2, clickSessions: 1, clickVisitors: 1, ctr: 25 });

    const pages = await pageTable(db, p, {});
    const landing = pages.find((r) => r.path === '/podcast-promo')!;
    expect(landing).toMatchObject({ views: 4, visitors: 4, entrances: 4, exits: 3, avgSeconds: 50, avgScroll: 65, reached50: 50, reached90: 50, converted: 1 });
    expect(pages.find((r) => r.path === '/pricing')).toMatchObject({ views: 1, exits: 1, entrances: 0 });

    const visitors = await visitorList(db, p, {}, { onlyConverted: true });
    expect(visitors.rows.map((r) => r.visitorId)).toEqual(['v-1']);
    const journey = await visitorJourney(db, 'v-1');
    expect(journey?.sessions).toHaveLength(1);
    expect(journey?.buttonClicks[0]).toMatchObject({ buttonId: 'hero-book', clicks: 2 });

    const [row] = await landingTable(db, p);
    expect(row).toMatchObject({ slug: 'podcast-promo', visits: 4, visitors: 4, views: 4, leads: 1, conversionRate: 25 });
  });
});
