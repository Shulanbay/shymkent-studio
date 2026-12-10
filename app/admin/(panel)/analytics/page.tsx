import Link from 'next/link';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { cardClass, inputClass, linkButtonClass, PageHeader } from '@/components/admin/ui';
import { previousPeriod, resolvePeriod } from '@/lib/admin/metrics';
import { isMessageKey, type Formatters, type MessageKey, type Translate } from '@/lib/admin-i18n';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { logAnalyticsView } from '@/lib/analytics/server/access-log';
import {
  campaignTable,
  compare,
  computeKpis,
  filterOptions,
  firstPartySince,
  itemTable,
  landingTable,
  lookbackStart,
  parseFilters,
  recentRequests,
  sourceTable,
  type Kpis,
} from '@/lib/analytics/server/reports';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { log } from '@/lib/log';
import { formatBookingNumber, formatTourNumber } from '@/lib/public/schemas';
import { studioDayRange, todayInStudio } from '@/lib/time';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('an.metaTitle') };
}
export const dynamic = 'force-dynamic';

const PERIODS = ['today', 'yesterday', '7d', '30d', 'month', 'prev_month', 'custom'] as const;

/** Known platform / channel values are translated; anything else is data and shown as is. */
const platformName = (t: Translate, p: string | null) => (p ? (isMessageKey(`platform.${p}`) ? t(`platform.${p}` as MessageKey) : p) : '—');
const channelName = (t: Translate, c: string | null) => (c ? (isMessageKey(`channel.${c}`) ? t(`channel.${c}` as MessageKey) : c) : '—');

interface I18n {
  t: Translate;
  f: Formatters;
}

function Delta({ value, inverse, t, f }: I18n & { value: number | null; inverse?: boolean }) {
  if (value === null) return <span className="text-xs text-text-secondary">{t('common.noComparison')}</span>;
  const good = inverse ? value < 0 : value > 0;
  const bad = inverse ? value > 0 : value < 0;
  return (
    <span className={`text-xs font-semibold ${good ? 'text-green-700' : bad ? 'text-red-700' : 'text-text-secondary'}`}>
      {t('common.changePrev', { value: f.change(value) })}
    </span>
  );
}

function Kpi({ label, value, delta, inverse, hint, t, f }: I18n & { label: string; value: string; delta?: number | null; inverse?: boolean; hint?: string }) {
  return (
    <div className={`${cardClass} min-w-0`} data-kpi>
      <dt className="text-xs text-text-secondary break-words hyphens-auto">{label}</dt>
      <dd className="mt-1 text-xl sm:text-2xl font-bold break-words tabular-nums">{value}</dd>
      {delta !== undefined && (
        <dd className="mt-1">
          <Delta value={delta} inverse={inverse} t={t} f={f} />
        </dd>
      )}
      {hint && <dd className="mt-1 text-xs text-text-secondary break-words">{hint}</dd>}
    </div>
  );
}

function Table({ caption, head, rows, empty }: { caption: string; head: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <section className={`${cardClass} min-w-0 overflow-x-auto`} aria-label={caption}>
      <h2 className="mb-3 text-lg font-bold">{caption}</h2>
      {rows.length === 0 ? (
        <p className="py-4 text-sm text-text-secondary">{empty}</p>
      ) : (
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-xs text-text-secondary">
              {head.map((h) => (
                <th key={h} scope="col" className="py-2 pr-3 align-bottom font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-border-light last:border-0">
                {r.map((c, j) => (
                  <td key={j} className={`py-2 pr-3 ${j > 0 ? 'tabular-nums' : 'break-words'}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Funnel({ k, t, f }: I18n & { k: Kpis }) {
  const steps = [
    [t('an.fu.sessions'), k.sessions],
    [t('an.fu.viewed'), k.viewedOffer],
    [t('an.fu.begun'), k.begun],
    [t('an.fu.sent'), k.completedSessions],
    [t('an.fu.confirmed'), k.confirmed],
  ] as const;
  const top = Math.max(1, k.sessions, k.confirmed);
  return (
    <section id="booking-funnel" className={`${cardClass} min-w-0 scroll-mt-6`} aria-label={t('an.funnel')}>
      <h2 className="mb-1 text-lg font-bold">{t('an.funnel')}</h2>
      <p className="mb-4 text-xs text-text-secondary">{t('an.funnelHint')}</p>
      <ol className="space-y-3">
        {steps.map(([label, value], i) => {
          const prev = i > 0 ? steps[i - 1][1] : null;
          return (
            <li key={label}>
              <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                <span className="min-w-0 break-words">{label}</span>
                <span className="font-semibold tabular-nums">
                  {f.number(value)}
                  {prev !== null && prev > 0 && (
                    <span className="ml-2 text-xs font-normal text-text-secondary">{t('an.fu.ofPrev', { p: f.percent(Math.round((value / prev) * 1000) / 10) })}</span>
                  )}
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-bg-light" aria-hidden="true">
                <div className="h-2 rounded-full bg-brand-gradient" style={{ width: `${Math.min(100, (value / top) * 100)}%` }} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function MarketingInsights({ k, hasSpend, canManage, t, f }: I18n & { k: Kpis; hasSpend: boolean; canManage: boolean }) {
  const insights: { tone: string; title: string; text: string; href?: string; action?: string }[] = [];
  if (k.sessions === 0) {
    insights.push({ tone: 'border-blue-200 bg-blue-50 text-blue-950', title: t('an.insight.noTraffic.title'), text: t('an.insight.noTraffic.text'), href: '/admin/analytics/diagnostics', action: t('an.diagnostics') });
  } else {
    const bookingStartRate = (k.begun / k.sessions) * 100;
    if (k.sessions >= 20 && bookingStartRate < 5) {
      insights.push({ tone: 'border-amber-200 bg-amber-50 text-amber-950', title: t('an.insight.lowBooking.title'), text: t('an.insight.lowBooking.text', { rate: f.percent(Math.round(bookingStartRate * 10) / 10) }), href: '/admin/analytics/buttons', action: t('ar.tab.buttons') });
    }
    if (k.begun >= 5 && k.completedSessions / k.begun < 0.3) {
      insights.push({ tone: 'border-amber-200 bg-amber-50 text-amber-950', title: t('an.insight.abandon.title'), text: t('an.insight.abandon.text'), href: '#booking-funnel', action: t('ar.tab.funnel') });
    }
    if (k.completedSessions > 0 && k.confirmed === 0) {
      insights.push({ tone: 'border-red-200 bg-red-50 text-red-950', title: t('an.insight.noSales.title'), text: t('an.insight.noSales.text'), href: '/admin/analytics/diagnostics', action: t('an.diagnostics') });
    }
  }
  if (!hasSpend) {
    insights.push({ tone: 'border-slate-200 bg-slate-50 text-slate-950', title: t('an.insight.noSpend.title'), text: t('an.insight.noSpend.text'), href: canManage ? '/admin/analytics/spend' : undefined, action: canManage ? t('an.spend') : undefined });
  }
  if (!insights.length) {
    insights.push({ tone: 'border-green-200 bg-green-50 text-green-950', title: t('an.insight.healthy.title'), text: t('an.insight.healthy.text') });
  }
  return (
    <section aria-labelledby="marketing-insights">
      <h2 id="marketing-insights" className="mb-2 text-sm font-bold uppercase tracking-wide text-text-secondary">{t('an.insights')}</h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {insights.map((item) => (
          <article key={item.title} className={`rounded-2xl border p-4 ${item.tone}`}>
            <h3 className="font-bold">{item.title}</h3>
            <p className="mt-1 text-sm leading-relaxed">{item.text}</p>
            {item.href && item.action && <Link href={item.href} className="mt-3 inline-block text-sm font-semibold underline underline-offset-2">{item.action} →</Link>}
          </article>
        ))}
      </div>
    </section>
  );
}

export default async function AnalyticsPage(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission('analytics:view');
  const { t, f, locale } = await getAdminI18n();
  const sp = await props.searchParams;
  const period = resolvePeriod(sp);
  const prev = previousPeriod(period);
  const filters = parseFilters(sp);
  const canManage = hasPermission(user.role, 'analytics:manage');
  await logAnalyticsView(prisma, user, 'dashboard');
  const i18n = { t, f };
  const nameOf = (x: { nameRu: string; nameKk: string }) => (locale === 'kk' ? x.nameKk : x.nameRu);

  let data;
  try {
    const [kpis, prevKpis, campaigns, sources, landings, items, recent, options, since, services, rooms] = await Promise.all([
      computeKpis(prisma, period, filters),
      computeKpis(prisma, prev, filters),
      campaignTable(prisma, period, filters),
      sourceTable(prisma, period, filters),
      landingTable(prisma, period, filters),
      itemTable(prisma, period, filters),
      recentRequests(prisma, period, filters),
      filterOptions(prisma, studioDayRange(lookbackStart(todayInStudio())).start),
      firstPartySince(prisma),
      prisma.service.findMany({ select: { slug: true, nameRu: true, nameKk: true }, orderBy: { sortOrder: 'asc' } }),
      prisma.room.findMany({ select: { slug: true, nameRu: true, nameKk: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    data = { kpis, prevKpis, campaigns, sources, landings, items, recent, options, since, services, rooms };
  } catch (error) {
    log.error('analytics.dashboard_failed', { error });
    return (
      <div className="space-y-4 max-w-3xl">
        <PageHeader title={t('an.metaTitle')} />
        <p className={`${cardClass} text-sm`} role="alert">
          {t('an.unavailable', { name: '20261120090000_marketing_analytics' })}
        </p>
      </div>
    );
  }
  const { kpis: k, prevKpis, campaigns, sources, landings, items, recent, options, since, services, rooms } = data;
  const d = compare(k, prevKpis);
  // The active filter stays selectable even when the period has no rows for it.
  const withActive = (list: string[], v?: string) => (v && !list.includes(v) ? [v, ...list] : list);
  options.platforms = withActive(options.platforms, filters.platform);
  options.campaigns = withActive(options.campaigns, filters.campaign);
  options.sources = withActive(options.sources, filters.source);
  const hasSpend = campaigns.some((c) => c.spend !== null) || k.spendEntries > 0;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  const num = (v: number | null | undefined) => f.number(v);
  const money = (v: number | null | undefined) => f.money(v);
  const pct = (v: number | null | undefined) => f.percent(v);
  const roas = (v: number | null) => (v === null ? '—' : t('an.roasValue', { n: f.number(v) }));

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title={t('an.title')}
        description={t('an.periodLine', {
          label: t(`period.${period.key}`),
          from: f.day(period.firstDay),
          to: f.day(period.lastDay),
          pfrom: f.day(prev.firstDay),
          pto: f.day(prev.lastDay),
        })}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/analytics/diagnostics" className={linkButtonClass}>
              {t('an.diagnostics')}
            </Link>
            {canManage && (
              <Link href="/admin/analytics/spend" className={linkButtonClass}>
                {t('an.spend')}
              </Link>
            )}
            <a href={`/admin/analytics/export${qs ? `?${qs}` : ''}`} className={linkButtonClass}>
              {t('an.csv')}
            </a>
          </div>
        }
      />

      <AnalyticsNav active="/admin/analytics" query={qs} />

      <form method="get" className={`${cardClass} grid gap-3 sm:grid-cols-2 lg:grid-cols-4`} aria-label={t('an.filters')}>
        <div>
          <label htmlFor="f-period" className="mb-1 block text-xs font-semibold">
            {t('an.f.period')}
          </label>
          <select id="f-period" name="period" defaultValue={period.key} className={inputClass}>
            {PERIODS.map((v) => (
              <option key={v} value={v}>
                {t(`period.${v}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <label htmlFor="f-from" className="mb-1 block text-xs font-semibold">
              {t('an.f.from')}
            </label>
            <input id="f-from" type="date" name="from" defaultValue={period.key === 'custom' ? period.firstDay : ''} className={inputClass} />
          </div>
          <div className="min-w-0">
            <label htmlFor="f-to" className="mb-1 block text-xs font-semibold">
              {t('an.f.to')}
            </label>
            <input id="f-to" type="date" name="to" defaultValue={period.key === 'custom' ? period.lastDay : ''} className={inputClass} />
          </div>
        </div>
        <div>
          <label htmlFor="f-platform" className="mb-1 block text-xs font-semibold">
            {t('an.f.platform')}
          </label>
          <select id="f-platform" name="platform" defaultValue={filters.platform ?? ''} className={inputClass}>
            <option value="">{t('common.all')}</option>
            {options.platforms.map((p) => (
              <option key={p} value={p}>
                {platformName(t, p)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-campaign" className="mb-1 block text-xs font-semibold">
            {t('an.f.campaign')}
          </label>
          <select id="f-campaign" name="campaign" defaultValue={filters.campaign ?? ''} className={inputClass}>
            <option value="">{t('common.all')}</option>
            {options.campaigns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-source" className="mb-1 block text-xs font-semibold">
            {t('an.f.source')}
          </label>
          <select id="f-source" name="source" defaultValue={filters.source ?? ''} className={inputClass}>
            <option value="">{t('common.all')}</option>
            {options.sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-item" className="mb-1 block text-xs font-semibold">
            {t('an.f.item')}
          </label>
          <select id="f-item" name="item" defaultValue={filters.item ?? ''} className={inputClass}>
            <option value="">{t('common.all')}</option>
            <optgroup label={t('an.f.tariffs')}>
              {services.map((s) => (
                <option key={s.slug} value={`pkg:${s.slug}`}>
                  {nameOf(s)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('an.f.rooms')}>
              {rooms.map((r) => (
                <option key={r.slug} value={`room:${r.slug}`}>
                  {nameOf(r)}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="submit" className="btn-primary !min-h-[40px] !py-2 text-sm">
            {t('common.apply')}
          </button>
          <Link href="/admin/analytics" className="text-sm underline underline-offset-2">
            {t('common.reset')}
          </Link>
        </div>
      </form>

      <p className="text-xs text-text-secondary">{t('an.dataNote', { since: since ? t('an.since', { d: f.dateTime(since) }) : t('an.noDataYet') })}</p>

      <MarketingInsights k={k} hasSpend={hasSpend} canManage={canManage} {...i18n} />

      <section aria-label={t('an.g.traffic')}>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-text-secondary">{t('an.g.traffic')}</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Kpi {...i18n} label={t('an.k.visitors')} value={num(k.visitors)} delta={d.visitors} />
          <Kpi {...i18n} label={t('an.k.sessions')} value={num(k.sessions)} delta={d.sessions} />
          <Kpi {...i18n} label={t('an.k.new')} value={num(k.newSessions)} delta={d.newSessions} />
          <Kpi {...i18n} label={t('an.k.returning')} value={num(k.returningSessions)} delta={d.returningSessions} />
          <Kpi {...i18n} label={t('an.k.pageViews')} value={num(k.pageViews)} delta={d.pageViews} />
        </dl>
      </section>

      <section aria-label={t('an.g.requests')}>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-text-secondary">{t('an.g.requests')}</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Kpi {...i18n} label={t('an.k.leads')} value={num(k.leads)} delta={d.leads} hint={t('an.k.leadsHint', { b: f.number(k.bookingRequests), t: f.number(k.tourRequests) })} />
          <Kpi {...i18n} label={t('an.k.begun')} value={num(k.begun)} delta={d.begun} hint={t('an.k.begunHint')} />
          <Kpi {...i18n} label={t('an.k.abandoned')} value={num(k.abandoned)} delta={d.abandoned} inverse hint={t('an.k.abandonedHint')} />
          <Kpi {...i18n} label={t('an.k.confirmed')} value={num(k.confirmed)} delta={d.confirmed} />
          <Kpi {...i18n} label={t('an.k.cancelled')} value={num(k.cancelled)} delta={d.cancelled} inverse />
          <Kpi {...i18n} label={t('an.k.cr')} value={pct(k.conversionRate)} delta={d.conversionRate} />
          <Kpi {...i18n} label={t('an.k.l2b')} value={pct(k.leadToBooking)} delta={d.leadToBooking} />
          <Kpi {...i18n} label={t('an.k.timeToRequest')} value={f.duration(k.avgHoursToRequest)} hint={t('an.k.fromFirstVisit')} />
          <Kpi {...i18n} label={t('an.k.timeToPurchase')} value={f.duration(k.avgHoursToConfirm)} hint={t('an.k.toConfirmHint')} />
        </dl>
      </section>

      <section aria-label={t('an.g.money')}>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-text-secondary">{t('an.g.money')}</h2>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
          <Kpi {...i18n} label={t('an.k.revenue')} value={money(k.revenue)} delta={d.revenue} hint={t('an.k.revenueHint')} />
          <Kpi {...i18n} label={t('an.k.confirmedValue')} value={money(k.confirmedValue)} delta={d.confirmedValue} />
          <Kpi {...i18n} label={t('an.k.aov')} value={money(k.avgOrderValue)} delta={d.avgOrderValue} />
          <Kpi {...i18n} label={t('an.k.spend')} value={k.spendEntries ? money(k.spend) : '—'} delta={k.spendEntries ? d.spend : undefined} />
          <Kpi {...i18n} label={t('an.k.cpl')} value={money(k.costPerLead)} delta={k.costPerLead !== null ? d.costPerLead : undefined} inverse />
          <Kpi {...i18n} label={t('an.k.cpa')} value={money(k.costPerBooking)} delta={k.costPerBooking !== null ? d.costPerBooking : undefined} inverse />
          <Kpi {...i18n} label={t('an.k.roas')} value={roas(k.roas)} delta={k.roas !== null ? d.roas : undefined} />
        </dl>
        {!hasSpend && (
          <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="cost-not-configured">
            <strong>{t('an.costNotConfigured')}</strong> {t('an.costNote', { how: canManage ? t('an.costHowManage') : t('an.costHowOwner') })}
            {canManage && (
              <>
                {' '}
                <Link href="/admin/analytics/spend" className="underline">
                  {t('an.spend')}
                </Link>
              </>
            )}
          </p>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Funnel k={k} {...i18n} />
        <Table
          caption={t('an.t.items')}
          head={[t('an.t.item'), t('an.t.views'), t('an.t.requests'), t('an.t.confirmed'), t('an.t.confirmedValue')]}
          rows={items.map((i) => [
            i.kind === 'pkg' ? t('an.t.tariffItem', { name: locale === 'kk' ? i.nameKk : i.name }) : t('an.t.roomItem', { name: locale === 'kk' ? i.nameKk : i.name }),
            num(i.views),
            num(i.requests),
            num(i.confirmed),
            money(i.value),
          ])}
          empty={t('common.noDataPeriod')}
        />
      </div>

      <div id="campaigns" className="scroll-mt-6">
        <Table
          caption={t('an.t.campaigns')}
          head={[
          t('an.t.platform'),
          t('an.t.campaign'),
          t('an.t.clicks'),
          t('an.t.visits'),
          t('an.t.requests'),
          t('an.t.begun'),
          t('an.t.purchases'),
          t('an.t.cr'),
          t('an.t.spend'),
          t('an.t.cpl'),
          t('an.t.cpa'),
          t('an.t.revenue'),
          t('an.k.roas'),
        ]}
          rows={campaigns.map((c) => [
          platformName(t, c.platform),
          c.campaign ?? t('an.t.noCampaign'),
          c.clicks === null ? '—' : num(c.clicks),
          num(c.sessions),
          num(c.leads),
          num(c.begun),
          num(c.confirmed),
          pct(c.conversionRate),
          c.spend === null ? <span className="text-xs text-text-secondary">{t('an.t.notConfigured')}</span> : money(c.spend),
          money(c.costPerLead),
          money(c.costPerBooking),
          money(c.revenue),
          roas(c.roas),
          ])}
          empty={t('an.t.campaignsEmpty')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Table
          caption={t('an.t.sources')}
          head={[t('an.t.platform'), t('an.t.channel'), t('an.t.sourceMedium'), t('an.k.sessions'), t('an.t.visitors'), t('an.t.requests'), t('an.t.conf')]}
          rows={sources.map((s) => [
            platformName(t, s.platform),
            channelName(t, s.channel),
            [s.source, s.medium].filter(Boolean).join(' / ') || '—',
            num(s.sessions),
            num(s.visitors),
            num(s.leads),
            num(s.confirmed),
          ])}
          empty={t('common.noDataPeriod')}
        />
        <Table
          caption={t('an.t.landings')}
          head={[t('an.t.landing'), t('an.k.sessions'), t('an.t.withRequest'), t('an.t.cr')]}
          rows={landings.map((l) => [
            <code key="p" className="text-xs break-all">
              {l.path}
            </code>,
            num(l.sessions),
            num(l.converted),
            pct(l.conversionRate),
          ])}
          empty={t('common.noDataPeriod')}
        />
      </div>

      <Table
        caption={t('an.t.recent')}
        head={[t('an.t.number'), t('common.date'), t('common.tariff'), t('common.status'), t('common.amount'), t('common.source'), t('an.t.campaign')]}
        rows={recent.map((r) => [
          r.kind === 'booking' ? formatBookingNumber(r.number) : formatTourNumber(r.number),
          f.dateTime(r.createdAt),
          (locale === 'kk' ? r.itemKk : r.item) ?? t('an.t.tour'),
          labelOf(t, r.kind === 'booking' ? 'bookingStatus' : 'tourStatus', r.status),
          r.value === null ? '—' : money(r.value),
          r.platform ? `${platformName(t, r.platform)} · ${channelName(t, r.channel)}` : t('an.t.notRecorded'),
          r.campaign ?? '—',
        ])}
        empty={t('an.t.recentEmpty')}
      />
    </div>
  );
}
