import 'server-only';
import { Prisma, type PrismaClient } from '@prisma/client';
import { ratio, type Period } from '@/lib/admin/metrics';
import { sessionWhere, type AnalyticsFilters } from './reports';

// Detailed marketing reports (first-party, consented visitors only):
// buttons (impressions, clicks, CTR), pages (reading depth and time, exits),
// anonymous visitor journeys, landing pages. No personal data is read.

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/** Events that are a click on a button. */
export const CLICK_EVENTS = ['click_cta', 'click_book_now', 'select_package', 'click_phone', 'click_email', 'click_whatsapp', 'click_instagram', 'click_telegram', 'click_map'];
const CONVERSIONS = ['booking_request_submitted', 'purchase', 'booking_completed', 'generate_lead'];

export interface ButtonRow {
  buttonId: string;
  path: string;
  label: string | null;
  /** Sessions in which the button was seen (half visible). */
  seenSessions: number;
  impressions: number;
  clicks: number;
  clickSessions: number;
  clickVisitors: number;
  /** % of sessions that saw the button and clicked it. */
  ctr: number | null;
}

export async function buttonTable(db: PrismaClient, p: Period, f: AnalyticsFilters, opts: { path?: string } = {}): Promise<ButtonRow[]> {
  const sw = sessionWhere(p, f);
  const pathFilter = opts.path ? Prisma.sql`AND e."path" = ${opts.path}` : Prisma.empty;
  const rows = await db.$queryRaw<
    { bid: string; path: string; label: string | null; seen: bigint | null; impressions: bigint | null; clicks: bigint | null; click_sessions: bigint | null; click_visitors: bigint | null }[]
  >`
    WITH s AS (SELECT s."id", s."visitorId" FROM "AnalyticsSession" s WHERE ${sw}),
    imp AS (
      SELECT e."params"->>'button_id' AS bid, e."path", COUNT(DISTINCT e."sessionId") AS seen, COUNT(*) AS impressions, MAX(e."params"->>'button_name') AS label
      FROM "AnalyticsEvent" e JOIN s ON s."id" = e."sessionId"
      WHERE e."name" = 'cta_impression' AND e."params" ? 'button_id' ${pathFilter}
      GROUP BY 1, 2),
    clk AS (
      SELECT e."params"->>'button_id' AS bid, e."path", COUNT(*) AS clicks, COUNT(DISTINCT e."sessionId") AS click_sessions,
             COUNT(DISTINCT s."visitorId") AS click_visitors, MAX(e."params"->>'button_name') AS label
      FROM "AnalyticsEvent" e JOIN s ON s."id" = e."sessionId"
      WHERE e."name" = ANY(${CLICK_EVENTS}::text[]) AND e."params" ? 'button_id' ${pathFilter}
      GROUP BY 1, 2)
    SELECT COALESCE(imp.bid, clk.bid) AS bid, COALESCE(imp."path", clk."path") AS "path", COALESCE(clk.label, imp.label) AS label,
           imp.seen, imp.impressions, clk.clicks, clk.click_sessions, clk.click_visitors
    FROM imp FULL OUTER JOIN clk ON imp.bid = clk.bid AND imp."path" = clk."path"
    ORDER BY clk.clicks DESC NULLS LAST, imp.impressions DESC NULLS LAST
    LIMIT 300`;
  return rows.map((r) => ({
    buttonId: r.bid,
    path: r.path,
    label: r.label,
    seenSessions: n(r.seen),
    impressions: n(r.impressions),
    clicks: n(r.clicks),
    clickSessions: n(r.click_sessions),
    clickVisitors: n(r.click_visitors),
    ctr: n(r.seen) > 0 ? ratio(Math.min(n(r.click_sessions), n(r.seen)), n(r.seen)) : null,
  }));
}

export interface PageRow {
  path: string;
  views: number;
  visitors: number;
  entrances: number;
  exits: number;
  exitRate: number | null;
  avgSeconds: number | null;
  avgScroll: number | null;
  /** % of measured page views that reached half / 90 % of the page. */
  reached50: number | null;
  reached90: number | null;
  /** Sessions that viewed the page and sent a request (booking or form). */
  converted: number;
}

export async function pageTable(db: PrismaClient, p: Period, f: AnalyticsFilters): Promise<PageRow[]> {
  const sw = sessionWhere(p, f);
  const rows = await db.$queryRaw<
    { path: string; views: bigint; visitors: bigint; entrances: bigint | null; exits: bigint | null; avg_sec: number | null; avg_scroll: number | null; r50: bigint | null; r90: bigint | null; measured: bigint | null; converted: bigint | null }[]
  >`
    WITH s AS (SELECT s."id", s."visitorId", s."landingPath" FROM "AnalyticsSession" s WHERE ${sw}),
    e AS (SELECT e.* FROM "AnalyticsEvent" e JOIN s ON s."id" = e."sessionId"),
    pv AS (SELECT e."path", COUNT(*) AS views, COUNT(DISTINCT s."visitorId") AS visitors FROM e JOIN s ON s."id" = e."sessionId" WHERE e."name" = 'page_view' GROUP BY 1),
    eng AS (
      SELECT e."path", AVG((e."params"->>'engaged_seconds')::int) AS avg_sec, AVG((e."params"->>'percent_scrolled')::int) AS avg_scroll,
             COUNT(*) FILTER (WHERE (e."params"->>'percent_scrolled')::int >= 50) AS r50,
             COUNT(*) FILTER (WHERE (e."params"->>'percent_scrolled')::int >= 90) AS r90, COUNT(*) AS measured
      FROM e WHERE e."name" = 'page_engagement' GROUP BY 1),
    ent AS (SELECT "landingPath" AS "path", COUNT(*) AS entrances FROM s GROUP BY 1),
    last AS (SELECT DISTINCT ON (e."sessionId") e."sessionId", e."path" FROM e WHERE e."name" = 'page_view' ORDER BY e."sessionId", e."createdAt" DESC, e."id" DESC),
    ex AS (SELECT "path", COUNT(*) AS exits FROM last GROUP BY 1),
    conv AS (
      SELECT v."path", COUNT(DISTINCT v."sessionId") AS converted
      FROM e v WHERE v."name" = 'page_view' AND EXISTS (SELECT 1 FROM e c WHERE c."sessionId" = v."sessionId" AND c."name" = ANY(${CONVERSIONS}::text[]))
      GROUP BY 1)
    SELECT pv."path", pv.views, pv.visitors, ent.entrances, ex.exits, eng.avg_sec, eng.avg_scroll, eng.r50, eng.r90, eng.measured, conv.converted
    FROM pv LEFT JOIN eng ON eng."path" = pv."path" LEFT JOIN ent ON ent."path" = pv."path" LEFT JOIN ex ON ex."path" = pv."path" LEFT JOIN conv ON conv."path" = pv."path"
    ORDER BY pv.views DESC LIMIT 100`;
  return rows.map((r) => ({
    path: r.path,
    views: n(r.views),
    visitors: n(r.visitors),
    entrances: n(r.entrances),
    exits: n(r.exits),
    exitRate: ratio(n(r.exits), n(r.views)),
    avgSeconds: r.avg_sec === null ? null : Math.round(Number(r.avg_sec)),
    avgScroll: r.avg_scroll === null ? null : Math.round(Number(r.avg_scroll)),
    reached50: n(r.measured) ? ratio(n(r.r50), n(r.measured)) : null,
    reached90: n(r.measured) ? ratio(n(r.r90), n(r.measured)) : null,
    converted: n(r.converted),
  }));
}

export interface VisitorRow {
  visitorId: string;
  sessions: number;
  firstSeen: Date;
  lastSeen: Date;
  platform: string;
  channel: string;
  campaign: string | null;
  device: string | null;
  pageViews: number;
  clicks: number;
  converted: boolean;
}

export async function visitorList(db: PrismaClient, p: Period, f: AnalyticsFilters, opts: { page?: number; onlyConverted?: boolean } = {}): Promise<{ rows: VisitorRow[]; total: number }> {
  const sw = sessionWhere(p, f);
  const page = Math.max(1, opts.page ?? 1);
  const conv = opts.onlyConverted ? Prisma.sql`WHERE v.converted` : Prisma.empty;
  const rows = await db.$queryRaw<
    { visitorId: string; sessions: bigint; first_seen: Date; last_seen: Date; platform: string; channel: string; campaign: string | null; device: string | null; page_views: bigint; clicks: bigint; converted: boolean; total: bigint }[]
  >`
    WITH s AS (SELECT s.* FROM "AnalyticsSession" s WHERE ${sw}),
    v AS (
      SELECT s."visitorId",
        COUNT(*) AS sessions, MIN(s."startedAt") AS first_seen, MAX(s."lastSeenAt") AS last_seen,
        (ARRAY_AGG(s."platform" ORDER BY s."startedAt"))[1] AS platform,
        (ARRAY_AGG(s."channel" ORDER BY s."startedAt"))[1] AS channel,
        (ARRAY_AGG(s."campaign" ORDER BY s."startedAt"))[1] AS campaign,
        (ARRAY_AGG(s."device" ORDER BY s."lastSeenAt" DESC))[1] AS device,
        SUM(s."pageViews") AS page_views,
        (SELECT COUNT(*) FROM "AnalyticsEvent" e JOIN s s2 ON s2."id" = e."sessionId" WHERE s2."visitorId" = s."visitorId" AND e."name" = ANY(${CLICK_EVENTS}::text[])) AS clicks,
        EXISTS (SELECT 1 FROM "AnalyticsEvent" e JOIN s s2 ON s2."id" = e."sessionId" WHERE s2."visitorId" = s."visitorId" AND e."name" = ANY(${CONVERSIONS}::text[])) AS converted
      FROM s GROUP BY s."visitorId")
    SELECT v.*, COUNT(*) OVER () AS total FROM v ${conv}
    ORDER BY v.last_seen DESC LIMIT 50 OFFSET ${(page - 1) * 50}`;
  return {
    total: rows.length ? n(rows[0].total) : 0,
    rows: rows.map((r) => ({
      visitorId: r.visitorId,
      sessions: n(r.sessions),
      firstSeen: r.first_seen,
      lastSeen: r.last_seen,
      platform: r.platform,
      channel: r.channel,
      campaign: r.campaign,
      device: r.device,
      pageViews: n(r.page_views),
      clicks: n(r.clicks),
      converted: r.converted,
    })),
  };
}

export interface JourneyEvent {
  at: Date;
  name: string;
  path: string;
  buttonId: string | null;
  label: string | null;
  detail: string | null;
}

export interface VisitorJourney {
  visitorId: string;
  sessions: {
    id: string;
    startedAt: Date;
    lastSeenAt: Date;
    platform: string;
    channel: string;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    landingPath: string;
    device: string | null;
    events: JourneyEvent[];
  }[];
  /** How many times each button was clicked by this visitor. */
  buttonClicks: { buttonId: string; label: string | null; clicks: number }[];
  /** Requests this browser sent (number and status only, no contact data). */
  requests: { kind: 'booking' | 'tour' | 'lead'; number: string; status: string; createdAt: Date }[];
}

export async function visitorJourney(db: PrismaClient, visitorId: string): Promise<VisitorJourney | null> {
  const sessions = await db.analyticsSession.findMany({
    where: { visitorId },
    orderBy: { startedAt: 'desc' },
    take: 30,
    include: { events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 400 } },
  });
  if (!sessions.length) return null;
  const pick = (params: unknown, key: string) => {
    const v = (params as Record<string, unknown> | null)?.[key];
    return typeof v === 'string' || typeof v === 'number' ? String(v) : null;
  };
  const clicks = new Map<string, { label: string | null; clicks: number }>();
  const mapped = sessions.map((s) => ({
    id: s.id,
    startedAt: s.startedAt,
    lastSeenAt: s.lastSeenAt,
    platform: s.platform,
    channel: s.channel,
    source: s.source,
    medium: s.medium,
    campaign: s.campaign,
    landingPath: s.landingPath,
    device: s.device,
    events: s.events
      .filter((e) => e.name !== 'cta_impression')
      .map((e) => {
        const buttonId = pick(e.params, 'button_id');
        if (buttonId && CLICK_EVENTS.includes(e.name)) {
          const c = clicks.get(buttonId) ?? { label: pick(e.params, 'button_name'), clicks: 0 };
          c.clicks++;
          clicks.set(buttonId, c);
        }
        const detail =
          e.name === 'scroll_depth'
            ? `${pick(e.params, 'percent_scrolled')}%`
            : e.name === 'page_engagement'
              ? `${pick(e.params, 'engaged_seconds')} s · ${pick(e.params, 'percent_scrolled')}%`
              : (pick(e.params, 'package_id') ?? pick(e.params, 'service_id') ?? pick(e.params, 'section_name') ?? pick(e.params, 'booking_id'));
        return { at: e.createdAt, name: e.name, path: e.path, buttonId, label: pick(e.params, 'button_name'), detail };
      }),
  }));
  const attributions = await db.marketingAttribution.findMany({
    where: { visitorId },
    select: {
      createdAt: true,
      booking: { select: { bookingNumber: true, status: true } },
      tourRequest: { select: { requestNumber: true, status: true } },
      lead: { select: { id: true, status: true } },
    },
    take: 20,
  });
  const requests = attributions.flatMap((a): VisitorJourney['requests'] => {
    if (a.booking) return [{ kind: 'booking' as const, number: `SS-${String(a.booking.bookingNumber).padStart(5, '0')}`, status: a.booking.status, createdAt: a.createdAt }];
    if (a.tourRequest) return [{ kind: 'tour' as const, number: `T-${String(a.tourRequest.requestNumber).padStart(5, '0')}`, status: a.tourRequest.status, createdAt: a.createdAt }];
    if (a.lead) return [{ kind: 'lead' as const, number: `L-${a.lead.id.slice(-8)}`, status: a.lead.status, createdAt: a.createdAt }];
    return [];
  });
  return {
    visitorId,
    sessions: mapped,
    buttonClicks: [...clicks.entries()].map(([buttonId, v]) => ({ buttonId, ...v })).sort((a, b) => b.clicks - a.clicks),
    requests,
  };
}

export interface LandingRow {
  id: string;
  slug: string;
  locale: string;
  title: string;
  isPublished: boolean;
  visits: number;
  visitors: number;
  views: number;
  leads: number;
  bookings: number;
  confirmed: number;
  value: number;
  conversionRate: number | null;
  avgSeconds: number | null;
  avgScroll: number | null;
}

export async function landingTable(db: PrismaClient, p: Period): Promise<LandingRow[]> {
  const pages = await db.landingPage.findMany({ orderBy: { updatedAt: 'desc' }, select: { id: true, slug: true, locale: true, title: true, isPublished: true } });
  if (!pages.length) return [];
  const paths = pages.map((l) => (l.locale === 'kk' ? `/kk/${l.slug}` : `/${l.slug}`));
  const traffic = await db.$queryRaw<{ path: string; visits: bigint; visitors: bigint }[]>`
    SELECT s."landingPath" AS "path", COUNT(*) AS visits, COUNT(DISTINCT s."visitorId") AS visitors
    FROM "AnalyticsSession" s WHERE s."startedAt" >= ${p.from} AND s."startedAt" < ${p.to} AND s."landingPath" = ANY(${paths}::text[]) GROUP BY 1`;
  const views = await db.$queryRaw<{ path: string; views: bigint; avg_sec: number | null; avg_scroll: number | null }[]>`
    SELECT e."path", COUNT(*) FILTER (WHERE e."name" = 'page_view') AS views,
           AVG((e."params"->>'engaged_seconds')::int) FILTER (WHERE e."name" = 'page_engagement') AS avg_sec,
           AVG((e."params"->>'percent_scrolled')::int) FILTER (WHERE e."name" = 'page_engagement') AS avg_scroll
    FROM "AnalyticsEvent" e WHERE e."createdAt" >= ${p.from} AND e."createdAt" < ${p.to} AND e."path" = ANY(${paths}::text[]) GROUP BY 1`;
  const leads = await db.$queryRaw<{ slug: string; leads: bigint }[]>`
    SELECT a."landingSlug" AS slug, COUNT(*) AS leads FROM "MarketingAttribution" a
    WHERE a."leadId" IS NOT NULL AND a."createdAt" >= ${p.from} AND a."createdAt" < ${p.to} GROUP BY 1`;
  const bookings = await db.$queryRaw<{ path: string; bookings: bigint; confirmed: bigint; value: bigint | null }[]>`
    SELECT a."landingPath" AS "path", COUNT(*) AS bookings,
           COUNT(*) FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS confirmed,
           SUM(b."totalAmount") FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS value
    FROM "MarketingAttribution" a JOIN "Booking" b ON b."id" = a."bookingId"
    WHERE b."createdAt" >= ${p.from} AND b."createdAt" < ${p.to} AND a."landingPath" = ANY(${paths}::text[]) GROUP BY 1`;
  return pages.map((l, i) => {
    const path = paths[i];
    const t = traffic.find((x) => x.path === path);
    const v = views.find((x) => x.path === path);
    const ld = leads.find((x) => x.slug === l.slug);
    const b = bookings.find((x) => x.path === path);
    const requests = n(ld?.leads) + n(b?.bookings);
    return {
      id: l.id,
      slug: l.slug,
      locale: l.locale,
      title: l.title,
      isPublished: l.isPublished,
      visits: n(t?.visits),
      visitors: n(t?.visitors),
      views: n(v?.views),
      leads: n(ld?.leads),
      bookings: n(b?.bookings),
      confirmed: n(b?.confirmed),
      value: n(b?.value),
      conversionRate: ratio(requests, n(t?.visits)),
      avgSeconds: v?.avg_sec == null ? null : Math.round(Number(v.avg_sec)),
      avgScroll: v?.avg_scroll == null ? null : Math.round(Number(v.avg_scroll)),
    };
  });
}
