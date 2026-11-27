import Link from 'next/link';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { ReportTable } from '@/components/admin/analytics/ReportTable';
import { Badge, PageHeader, cardClass, inputClass } from '@/components/admin/ui';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { hasPermission } from '@/lib/auth/permissions';
import { landingTable } from '@/lib/analytics/server/reports-detail';
import { reportContext } from '@/lib/analytics/server/report-context';
import { prisma } from '@/lib/db';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('ar.tab.landings') };
}
export const dynamic = 'force-dynamic';

const PERIODS = ['today', 'yesterday', '7d', '30d', 'month', 'prev_month'] as const;

export default async function LandingsReport(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await props.searchParams;
  const { t, f, user, period, query } = await reportContext(sp);
  const rows = await landingTable(prisma, period).catch(() => []);
  const canEdit = hasPermission(user.role, 'marketing:manage');
  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title={t('ar.landings.title')} description={t('ar.landings.desc')} />
      <AnalyticsNav active="/admin/analytics/landings" query={query} />
      <form method="get" className={`${cardClass} flex flex-wrap items-end gap-3`}>
        <div>
          <label htmlFor="lp-period" className="mb-1 block text-xs font-semibold">
            {t('an.f.period')}
          </label>
          <select id="lp-period" name="period" defaultValue={period.key} className={inputClass}>
            {PERIODS.map((v) => (
              <option key={v} value={v}>
                {t(`period.${v}`)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-primary !min-h-[40px] !py-2 text-sm">
          {t('common.apply')}
        </button>
      </form>
      <ReportTable
        caption={t('ar.landings.table')}
        head={[t('ar.landing'), t('ar.visits'), t('ar.visitors'), t('ar.leads'), t('ar.bookings'), t('an.k.confirmed'), t('an.t.cr'), t('an.k.confirmedValue'), t('ar.avgTime'), t('ar.avgScroll')]}
        rows={rows.map((r) => [
          <span key="l">
            {canEdit ? (
              <Link href={`/admin/marketing/landings/${r.id}`} className="font-semibold text-brand-ink hover:underline">
                {r.title}
              </Link>
            ) : (
              <span className="font-semibold">{r.title}</span>
            )}{' '}
            {!r.isPublished && <Badge className="bg-gray-100 text-gray-700">{t('le.draft')}</Badge>}
            <br />
            <code className="text-xs text-text-secondary">
              /{r.locale === 'kk' ? 'kk/' : ''}
              {r.slug}
            </code>
          </span>,
          f.number(r.visits),
          f.number(r.visitors),
          f.number(r.leads),
          f.number(r.bookings),
          f.number(r.confirmed),
          f.percent(r.conversionRate),
          f.money(r.value),
          r.avgSeconds === null ? '—' : t('ar.sec', { n: r.avgSeconds }),
          r.avgScroll === null ? '—' : `${r.avgScroll}%`,
        ])}
        empty={t('ar.landings.empty')}
      />
    </div>
  );
}
