import 'server-only';
import { Prisma, type PrismaClient } from '@prisma/client';
import { addDays } from '@/lib/time';
import { percentChange, ratio, type Period } from '@/lib/admin/metrics';

// Marketing KPIs for the CRM. Every number comes from PostgreSQL:
//   - traffic (visitors, sessions, page views, funnel) from first-party analytics
//     (only visitors who allowed "Analytics" — the dashboard says so);
//   - requests, confirmations, cancellations and money from the CRM tables,
//     attributed to campaigns through MarketingAttribution (last touch);
//   - ad spend from AdSpend (entered by the owner) — never invented.
// No names, phones or emails are read here.

export interface AnalyticsFilters {
  platform?: string;
  campaign?: string;
  source?: string;
  /** "pkg:<tariff slug>" or "room:<room slug>". */
  item?: string;
}

const SAFE = /^[\w .:\-+()/@&а-яёәғқңөұүһіА-ЯЁӘҒҚҢӨҰҮҺІ]{1,120}$/u;
export function parseFilters(input: Record<string, string | undefined>): AnalyticsFilters {
  const pick = (k: string) => {
    const v = input[k]?.trim();
    return v && SAFE.test(v) ? v : undefined;
  };
  const item = pick('item');
  return {
    platform: pick('platform'),
    campaign: pick('campaign'),
    source: pick('source'),
    item: item && /^(pkg|room):[a-z0-9-]{1,32}$/.test(item) ? item : undefined,
  };
}

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

function itemParts(f: AnalyticsFilters): { kind: 'pkg' | 'room'; slug: string } | null {
  if (!f.item) return null;
  const [kind, slug] = f.item.split(':');
  return { kind: kind as 'pkg' | 'room', slug };
}

/** WHERE for AnalyticsSession s. */
export function sessionWhere(p: Period, f: AnalyticsFilters): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`s."startedAt" >= ${p.from} AND s."startedAt" < ${p.to}`];
  if (f.platform) parts.push(Prisma.sql`s."platform" = ${f.platform}`);
  if (f.campaign) parts.push(Prisma.sql`s."campaign" = ${f.campaign}`);
  if (f.source) parts.push(Prisma.sql`s."source" = ${f.source}`);
  const item = itemParts(f);
  if (item) {
    const key = item.kind === 'pkg' ? 'package_id' : 'service_id';
    const alt = item.kind === 'pkg' ? 'package_id' : 'room_id';
    parts.push(Prisma.sql`EXISTS (SELECT 1 FROM "AnalyticsEvent" ie WHERE ie."sessionId" = s."id" AND (ie."params"->>${key} = ${item.slug} OR ie."params"->>${alt} = ${item.slug}))`);
  }
  return Prisma.join(parts, ' AND ');
}

/** WHERE for public bookings b (LEFT JOIN "MarketingAttribution" a, JOIN "Service" sv, JOIN "Room" r). */
function bookingWhere(p: Period, f: AnalyticsFilters): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`b."createdAt" >= ${p.from} AND b."createdAt" < ${p.to} AND b."source" = 'website'`];
  if (f.platform) parts.push(Prisma.sql`a."platform" = ${f.platform}`);
  if (f.campaign) parts.push(Prisma.sql`a."campaign" = ${f.campaign}`);
  if (f.source) parts.push(Prisma.sql`a."source" = ${f.source}`);
  const item = itemParts(f);
  if (item) parts.push(item.kind === 'pkg' ? Prisma.sql`sv."slug" = ${item.slug}` : Prisma.sql`r."slug" = ${item.slug}`);
  return Prisma.join(parts, ' AND ');
}

function tourWhere(p: Period, f: AnalyticsFilters): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`t."createdAt" >= ${p.from} AND t."createdAt" < ${p.to}`];
  if (f.platform) parts.push(Prisma.sql`a."platform" = ${f.platform}`);
  if (f.campaign) parts.push(Prisma.sql`a."campaign" = ${f.campaign}`);
  if (f.source) parts.push(Prisma.sql`a."source" = ${f.source}`);
  // Tours have no tariff or room: an item filter excludes them.
  if (f.item) parts.push(Prisma.sql`FALSE`);
  return Prisma.join(parts, ' AND ');
}

const BOOKING_FROM = Prisma.sql`"Booking" b
  LEFT JOIN "MarketingAttribution" a ON a."bookingId" = b."id"
  JOIN "Service" sv ON sv."id" = b."serviceId"
  JOIN "Room" r ON r."id" = b."roomId"`;
const TOUR_FROM = Prisma.sql`"TourRequest" t LEFT JOIN "MarketingAttribution" a ON a."tourRequestId" = t."id"`;

export interface Kpis {
  visitors: number;
  sessions: number;
  newSessions: number;
  returningSessions: number;
  pageViews: number;
  /** Sessions that viewed a room or tariff / began a booking / sent a booking request / sent a tour request. */
  viewedOffer: number;
  begun: number;
  completedSessions: number;
  leadSessions: number;
  abandoned: number;
  bookingRequests: number;
  tourRequests: number;
  /** Booking + tour requests. */
  leads: number;
  confirmed: number;
  cancelled: number;
  /** Paid amount (net of refunds) of bookings requested in the period. */
  revenue: number;
  /** Total of confirmed / completed bookings requested in the period. */
  confirmedValue: number;
  avgOrderValue: number | null;
  /** % of sessions that sent a booking or tour request (first-party data). */
  conversionRate: number | null;
  leadToBooking: number | null;
  /** Hours from the first recorded visit to the request / to the confirmation (consented visitors only). */
  avgHoursToRequest: number | null;
  avgHoursToConfirm: number | null;
  spend: number;
  spendEntries: number;
  costPerLead: number | null;
  costPerBooking: number | null;
  roas: number | null;
}

export async function computeKpis(db: PrismaClient, p: Period, f: AnalyticsFilters): Promise<Kpis> {
  const sw = sessionWhere(p, f);
  const [traffic] = await db.$queryRaw<{ visitors: bigint; sessions: bigint; new_s: bigint; page_views: bigint }[]>`
    SELECT COUNT(DISTINCT s."visitorId") AS visitors, COUNT(*) AS sessions,
           COUNT(*) FILTER (WHERE s."isNewVisitor") AS new_s, COALESCE(SUM(s."pageViews"), 0) AS page_views
    FROM "AnalyticsSession" s WHERE ${sw}`;
  const [funnel] = await db.$queryRaw<{ viewed: bigint; begun: bigint; completed: bigint; lead: bigint; abandoned: bigint }[]>`
    WITH ev AS (
      SELECT s."id",
        BOOL_OR(e."name" IN ('view_service','view_package','select_service','select_package')) AS viewed,
        -- begin_booking / booking_completed: names used before 2026-12 (a paid booking was requested too).
        BOOL_OR(e."name" IN ('booking_started','begin_booking')) AS begun,
        BOOL_OR(e."name" IN ('booking_request_submitted','booking_completed')) AS completed,
        BOOL_OR(e."name" = 'generate_lead') AS lead
      FROM "AnalyticsSession" s JOIN "AnalyticsEvent" e ON e."sessionId" = s."id"
      WHERE ${sw} GROUP BY s."id")
    SELECT COUNT(*) FILTER (WHERE viewed OR begun OR completed) AS viewed, COUNT(*) FILTER (WHERE begun OR completed) AS begun,
           COUNT(*) FILTER (WHERE completed) AS completed, COUNT(*) FILTER (WHERE lead) AS lead,
           COUNT(*) FILTER (WHERE begun AND NOT completed) AS abandoned
    FROM ev`;
  const [bk] = await db.$queryRaw<{ requests: bigint; confirmed: bigint; cancelled: bigint; revenue: bigint | null; value: bigint | null; h_req: number | null }[]>`
    SELECT COUNT(*) AS requests,
           COUNT(*) FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS confirmed,
           COUNT(*) FILTER (WHERE b."status" = 'CANCELLED') AS cancelled,
           SUM(b."paidAmount") AS revenue,
           SUM(b."totalAmount") FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS value,
           AVG(EXTRACT(EPOCH FROM (b."createdAt" - a."firstTouchAt")) / 3600) FILTER (WHERE a."firstTouchAt" IS NOT NULL AND a."firstTouchAt" <= b."createdAt") AS h_req
    FROM ${BOOKING_FROM} WHERE ${bookingWhere(p, f)}`;
  const [conf] = await db.$queryRaw<{ h: number | null }[]>`
    SELECT AVG(EXTRACT(EPOCH FROM (c."at" - a."firstTouchAt")) / 3600) AS h
    FROM ${BOOKING_FROM}
    JOIN LATERAL (SELECT MIN(l."createdAt") AS at FROM "ActivityLog" l
                  WHERE l."entityType" = 'Booking' AND l."entityId" = b."id" AND l."action" = 'booking.status'
                    AND l."metadata"->>'to' IN ('CONFIRMED','COMPLETED')) c ON c."at" IS NOT NULL
    WHERE ${bookingWhere(p, f)} AND a."firstTouchAt" IS NOT NULL`;
  const [tr] = await db.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*) AS c FROM ${TOUR_FROM} WHERE ${tourWhere(p, f)}`;
  const spend = await spendFor(db, p, f);

  const sessions = n(traffic.sessions);
  const bookingRequests = n(bk.requests);
  const tourRequests = n(tr.c);
  const leads = bookingRequests + tourRequests;
  const confirmed = n(bk.confirmed);
  const confirmedValue = n(bk.value);
  const completedSessions = n(funnel?.completed);
  const leadSessions = n(funnel?.lead);
  return {
    visitors: n(traffic.visitors),
    sessions,
    newSessions: n(traffic.new_s),
    returningSessions: sessions - n(traffic.new_s),
    pageViews: n(traffic.page_views),
    viewedOffer: n(funnel?.viewed),
    begun: n(funnel?.begun),
    completedSessions,
    leadSessions,
    abandoned: n(funnel?.abandoned),
    bookingRequests,
    tourRequests,
    leads,
    confirmed,
    cancelled: n(bk.cancelled),
    revenue: n(bk.revenue),
    confirmedValue,
    avgOrderValue: confirmed > 0 ? Math.round(confirmedValue / confirmed) : null,
    conversionRate: ratio(completedSessions + leadSessions, sessions),
    leadToBooking: ratio(confirmed, leads),
    avgHoursToRequest: bk.h_req === null ? null : Math.round(Number(bk.h_req) * 10) / 10,
    avgHoursToConfirm: conf?.h === null || conf?.h === undefined ? null : Math.round(Number(conf.h) * 10) / 10,
    spend: spend.amount,
    spendEntries: spend.entries,
    costPerLead: spend.entries && leads ? Math.round(spend.amount / leads) : null,
    costPerBooking: spend.entries && confirmed ? Math.round(spend.amount / confirmed) : null,
    roas: spend.entries && spend.amount > 0 ? Math.round((confirmedValue / spend.amount) * 100) / 100 : null,
  };
}

const dayCount = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

/**
 * Spend overlapping the period. An entry that covers more days than the overlap
 * counts proportionally (e.g. a monthly amount within a 7-day period).
 */
export async function spendFor(db: PrismaClient, p: Period, f: AnalyticsFilters, rows?: SpendRow[]): Promise<{ amount: number; clicks: number; entries: number }> {
  const list = rows ?? (await loadSpend(db, p));
  let amount = 0;
  let clicks = 0;
  let entries = 0;
  for (const r of list) {
    if (f.platform && r.platform !== f.platform) continue;
    if (f.campaign && (r.campaign ?? '') !== f.campaign) continue;
    if (f.source || f.item) continue; // spend has no source / tariff dimension
    const share = overlapShare(r, p);
    amount += r.amount * share;
    clicks += (r.clicks ?? 0) * share;
    entries++;
  }
  return { amount: Math.round(amount), clicks: Math.round(clicks), entries };
}

export interface SpendRow {
  id: string;
  platform: string;
  campaign: string | null;
  dateFrom: string;
  dateTo: string;
  amount: number;
  clicks: number | null;
}

export function overlapShare(r: Pick<SpendRow, 'dateFrom' | 'dateTo'>, p: Pick<Period, 'firstDay' | 'lastDay'>): number {
  const start = r.dateFrom > p.firstDay ? r.dateFrom : p.firstDay;
  const end = r.dateTo < p.lastDay ? r.dateTo : p.lastDay;
  if (start > end) return 0;
  return dayCount(start, end) / dayCount(r.dateFrom, r.dateTo);
}

export async function loadSpend(db: PrismaClient, p: Period): Promise<SpendRow[]> {
  return db.adSpend.findMany({
    where: { dateFrom: { lte: p.lastDay }, dateTo: { gte: p.firstDay } },
    select: { id: true, platform: true, campaign: true, dateFrom: true, dateTo: true, amount: true, clicks: true },
  });
}

// ─── Breakdown tables ────────────────────────────────────────────────────────

export interface CampaignRow {
  platform: string;
  campaign: string | null;
  clicks: number | null;
  sessions: number;
  leads: number;
  begun: number;
  confirmed: number;
  conversionRate: number | null;
  spend: number | null;
  costPerLead: number | null;
  costPerBooking: number | null;
  revenue: number;
  roas: number | null;
}

/** Advertising platforms × campaigns (paid traffic + any campaign with spend). */
export async function campaignTable(db: PrismaClient, p: Period, f: AnalyticsFilters): Promise<CampaignRow[]> {
  const sw = sessionWhere(p, f);
  const sessions = await db.$queryRaw<{ platform: string; campaign: string | null; sessions: bigint; begun: bigint }[]>`
    SELECT s."platform", s."campaign", COUNT(*) AS sessions,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "AnalyticsEvent" e WHERE e."sessionId" = s."id" AND e."name" IN ('booking_started','begin_booking','booking_request_submitted','booking_completed'))) AS begun
    FROM "AnalyticsSession" s WHERE ${sw} AND s."channel" = 'paid' GROUP BY 1, 2`;
  const bookings = await db.$queryRaw<{ platform: string; campaign: string | null; leads: bigint; confirmed: bigint; value: bigint | null }[]>`
    SELECT a."platform", a."campaign", COUNT(*) AS leads,
      COUNT(*) FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS confirmed,
      SUM(b."totalAmount") FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS value
    FROM ${BOOKING_FROM} WHERE ${bookingWhere(p, f)} AND a."channel" = 'paid' GROUP BY 1, 2`;
  const tours = await db.$queryRaw<{ platform: string; campaign: string | null; leads: bigint }[]>`
    SELECT a."platform", a."campaign", COUNT(*) AS leads FROM ${TOUR_FROM} WHERE ${tourWhere(p, f)} AND a."channel" = 'paid' GROUP BY 1, 2`;
  const spendRows = await loadSpend(db, p);

  const map = new Map<string, CampaignRow>();
  const row = (platform: string, campaign: string | null) => {
    const key = `${platform}|${campaign ?? ''}`;
    let r = map.get(key);
    if (!r) {
      r = { platform, campaign, clicks: null, sessions: 0, leads: 0, begun: 0, confirmed: 0, conversionRate: null, spend: null, costPerLead: null, costPerBooking: null, revenue: 0, roas: null };
      map.set(key, r);
    }
    return r;
  };
  for (const s of sessions) Object.assign(row(s.platform, s.campaign), { sessions: n(s.sessions), begun: n(s.begun) });
  for (const b of bookings) {
    const r = row(b.platform, b.campaign);
    r.leads += n(b.leads);
    r.confirmed += n(b.confirmed);
    r.revenue += n(b.value);
  }
  for (const t of tours) row(t.platform, t.campaign).leads += n(t.leads);
  if (!f.source && !f.item) {
    for (const s of spendRows) {
      if (f.platform && s.platform !== f.platform) continue;
      if (f.campaign && (s.campaign ?? '') !== f.campaign) continue;
      const r = row(s.platform, s.campaign);
      const share = overlapShare(s, p);
      r.spend = Math.round((r.spend ?? 0) + s.amount * share);
      if (s.clicks !== null) r.clicks = Math.round((r.clicks ?? 0) + s.clicks * share);
    }
  }
  for (const r of map.values()) {
    r.conversionRate = ratio(r.leads, r.sessions);
    if (r.spend !== null) {
      r.costPerLead = r.leads ? Math.round(r.spend / r.leads) : null;
      r.costPerBooking = r.confirmed ? Math.round(r.spend / r.confirmed) : null;
      r.roas = r.spend > 0 ? Math.round((r.revenue / r.spend) * 100) / 100 : null;
    }
  }
  return [...map.values()].sort((a, b) => b.leads - a.leads || b.sessions - a.sessions);
}

export interface SourceRow {
  platform: string;
  channel: string;
  source: string | null;
  medium: string | null;
  sessions: number;
  visitors: number;
  leads: number;
  confirmed: number;
}

export async function sourceTable(db: PrismaClient, p: Period, f: AnalyticsFilters): Promise<SourceRow[]> {
  const sessions = await db.$queryRaw<{ platform: string; channel: string; source: string | null; medium: string | null; sessions: bigint; visitors: bigint }[]>`
    SELECT s."platform", s."channel", s."source", s."medium", COUNT(*) AS sessions, COUNT(DISTINCT s."visitorId") AS visitors
    FROM "AnalyticsSession" s WHERE ${sessionWhere(p, f)} GROUP BY 1, 2, 3, 4`;
  const leads = await db.$queryRaw<{ platform: string; channel: string; source: string | null; medium: string | null; leads: bigint; confirmed: bigint }[]>`
    SELECT x."platform", x."channel", x."source", x."medium", COUNT(*) AS leads, COUNT(*) FILTER (WHERE x."ok") AS confirmed FROM (
      SELECT COALESCE(a."platform", 'unknown') AS platform, COALESCE(a."channel", 'unknown') AS channel, a."source", a."medium", b."status" IN ('CONFIRMED','COMPLETED') AS ok
      FROM ${BOOKING_FROM} WHERE ${bookingWhere(p, f)}
      UNION ALL
      SELECT COALESCE(a."platform", 'unknown'), COALESCE(a."channel", 'unknown'), a."source", a."medium", FALSE
      FROM ${TOUR_FROM} WHERE ${tourWhere(p, f)}
    ) x GROUP BY 1, 2, 3, 4`;
  const map = new Map<string, SourceRow>();
  const key = (r: { platform: string; channel: string; source: string | null; medium: string | null }) => `${r.platform}|${r.channel}|${r.source ?? ''}|${r.medium ?? ''}`;
  for (const s of sessions) map.set(key(s), { platform: s.platform, channel: s.channel, source: s.source, medium: s.medium, sessions: n(s.sessions), visitors: n(s.visitors), leads: 0, confirmed: 0 });
  for (const l of leads) {
    const r = map.get(key(l)) ?? { platform: l.platform, channel: l.channel, source: l.source, medium: l.medium, sessions: 0, visitors: 0, leads: 0, confirmed: 0 };
    r.leads += n(l.leads);
    r.confirmed += n(l.confirmed);
    map.set(key(l), r);
  }
  return [...map.values()].sort((a, b) => b.sessions - a.sessions || b.leads - a.leads).slice(0, 30);
}

export interface LandingRow {
  path: string;
  sessions: number;
  converted: number;
  conversionRate: number | null;
}

export async function landingTable(db: PrismaClient, p: Period, f: AnalyticsFilters): Promise<LandingRow[]> {
  const rows = await db.$queryRaw<{ path: string; sessions: bigint; converted: bigint }[]>`
    SELECT s."landingPath" AS path, COUNT(*) AS sessions,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "AnalyticsEvent" e WHERE e."sessionId" = s."id" AND e."name" IN ('booking_request_submitted','booking_completed','generate_lead'))) AS converted
    FROM "AnalyticsSession" s WHERE ${sessionWhere(p, f)} GROUP BY 1 ORDER BY 2 DESC LIMIT 20`;
  return rows.map((r) => ({ path: r.path, sessions: n(r.sessions), converted: n(r.converted), conversionRate: ratio(n(r.converted), n(r.sessions)) }));
}

export interface ItemRow {
  kind: 'pkg' | 'room';
  slug: string;
  name: string;
  nameKk: string;
  views: number;
  requests: number;
  confirmed: number;
  value: number;
}

/** Tariffs (packages) and rooms: views (first-party) and requests / confirmed bookings (CRM). */
export async function itemTable(db: PrismaClient, p: Period, f: AnalyticsFilters): Promise<ItemRow[]> {
  const sw = sessionWhere(p, f);
  const views = await db.$queryRaw<{ kind: string; slug: string; views: bigint }[]>`
    SELECT CASE WHEN e."name" = 'view_package' THEN 'pkg' ELSE 'room' END AS kind,
           COALESCE(e."params"->>'package_id', e."params"->>'service_id') AS slug, COUNT(*) AS views
    FROM "AnalyticsEvent" e JOIN "AnalyticsSession" s ON s."id" = e."sessionId"
    WHERE ${sw} AND e."name" IN ('view_package','view_service') GROUP BY 1, 2`;
  const bw = bookingWhere(p, f);
  const pk = await db.$queryRaw<{ slug: string; name: string; requests: bigint; confirmed: bigint; value: bigint | null }[]>`
    SELECT sv."slug", sv."nameRu" AS name, COUNT(*) AS requests, COUNT(*) FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS confirmed,
      SUM(b."totalAmount") FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS value
    FROM ${BOOKING_FROM} WHERE ${bw} GROUP BY 1, 2`;
  const rm = await db.$queryRaw<{ slug: string; name: string; requests: bigint; confirmed: bigint; value: bigint | null }[]>`
    SELECT r."slug", r."nameRu" AS name, COUNT(*) AS requests, COUNT(*) FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS confirmed,
      SUM(b."totalAmount") FILTER (WHERE b."status" IN ('CONFIRMED','COMPLETED')) AS value
    FROM ${BOOKING_FROM} WHERE ${bw} GROUP BY 1, 2`;
  const names = new Map<string, { ru: string; kk: string }>();
  for (const s of await db.service.findMany({ select: { slug: true, nameRu: true, nameKk: true } })) names.set(`pkg:${s.slug}`, { ru: s.nameRu, kk: s.nameKk });
  for (const r of await db.room.findMany({ select: { slug: true, nameRu: true, nameKk: true } })) names.set(`room:${r.slug}`, { ru: r.nameRu, kk: r.nameKk });
  const map = new Map<string, ItemRow>();
  const get = (kind: 'pkg' | 'room', slug: string) => {
    const k = `${kind}:${slug}`;
    let r = map.get(k);
    if (!r) {
      r = { kind, slug, name: names.get(k)?.ru ?? slug, nameKk: names.get(k)?.kk ?? slug, views: 0, requests: 0, confirmed: 0, value: 0 };
      map.set(k, r);
    }
    return r;
  };
  for (const v of views) if (v.slug && names.has(`${v.kind}:${v.slug}`)) get(v.kind as 'pkg' | 'room', v.slug).views += n(v.views);
  for (const r of pk) Object.assign(get('pkg', r.slug), { requests: n(r.requests), confirmed: n(r.confirmed), value: n(r.value) });
  for (const r of rm) Object.assign(get('room', r.slug), { requests: n(r.requests), confirmed: n(r.confirmed), value: n(r.value) });
  return [...map.values()].sort((a, b) => a.kind.localeCompare(b.kind) || b.requests - a.requests || b.views - a.views);
}

export interface RecentRequest {
  kind: 'booking' | 'tour';
  number: number;
  createdAt: Date;
  status: string;
  item: string | null;
  itemKk: string | null;
  value: number | null;
  platform: string | null;
  channel: string | null;
  campaign: string | null;
}

/** Latest requests without any contact data (number, status, tariff, value, source). */
export async function recentRequests(db: PrismaClient, p: Period, f: AnalyticsFilters, limit = 15): Promise<RecentRequest[]> {
  const rows = await db.$queryRaw<RecentRequest[]>`
    SELECT * FROM (
      SELECT 'booking' AS kind, b."bookingNumber" AS number, b."createdAt", b."status"::text AS status, sv."nameRu" AS item, sv."nameKk" AS "itemKk", b."totalAmount" AS value,
             a."platform", a."channel", a."campaign"
      FROM ${BOOKING_FROM} WHERE ${bookingWhere(p, f)}
      UNION ALL
      SELECT 'tour', t."requestNumber", t."createdAt", t."status"::text, NULL, NULL, NULL, a."platform", a."channel", a."campaign"
      FROM ${TOUR_FROM} WHERE ${tourWhere(p, f)}
    ) x ORDER BY "createdAt" DESC LIMIT ${limit}`;
  return rows;
}

/** Values for the filter selects (only what exists in the data). */
export async function filterOptions(db: PrismaClient, since: Date) {
  const rows = await db.$queryRaw<{ platform: string; campaign: string | null; source: string | null }[]>`
    SELECT DISTINCT "platform", "campaign", "source" FROM (
      SELECT "platform", "campaign", "source" FROM "AnalyticsSession" WHERE "startedAt" >= ${since}
      UNION SELECT "platform", "campaign", "source" FROM "MarketingAttribution" WHERE "createdAt" >= ${since}
      UNION SELECT "platform", "campaign", NULL FROM "AdSpend"
    ) x LIMIT 500`;
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))].sort();
  return { platforms: uniq(rows.map((r) => r.platform)), campaigns: uniq(rows.map((r) => r.campaign)), sources: uniq(rows.map((r) => r.source)) };
}

export function compare(current: Kpis, previous: Kpis): Record<keyof Kpis, number | null> {
  const out = {} as Record<keyof Kpis, number | null>;
  for (const k of Object.keys(current) as (keyof Kpis)[]) {
    const a = current[k];
    const b = previous[k];
    out[k] = typeof a === 'number' && typeof b === 'number' ? percentChange(a, b) : null;
  }
  return out;
}

/** Since when first-party data exists (for the "collected since" note). */
export async function firstPartySince(db: PrismaClient): Promise<Date | null> {
  const first = await db.analyticsSession.findFirst({ orderBy: { startedAt: 'asc' }, select: { startedAt: true } });
  return first?.startedAt ?? null;
}

export const FILTER_LOOKBACK_DAYS = 400;
export const lookbackStart = (today: string) => addDays(today, -FILTER_LOOKBACK_DAYS);
