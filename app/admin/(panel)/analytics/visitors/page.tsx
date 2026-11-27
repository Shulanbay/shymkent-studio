import Link from 'next/link';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { FilterBar } from '@/components/admin/analytics/FilterBar';
import { ReportTable } from '@/components/admin/analytics/ReportTable';
import { Badge, PageHeader, Pagination } from '@/components/admin/ui';
import { isMessageKey, type MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { visitorList } from '@/lib/analytics/server/reports-detail';
import { reportContext } from '@/lib/analytics/server/report-context';
import { prisma } from '@/lib/db';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('ar.tab.visitors') };
}
export const dynamic = 'force-dynamic';

export default async function VisitorsReport(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await props.searchParams;
  const { t, f, period, filters, options, query } = await reportContext(sp);
  const page = Math.max(1, Number(sp.page) || 1);
  const onlyConverted = sp.converted === '1';
  const { rows, total } = await visitorList(prisma, period, filters, { page, onlyConverted }).catch(() => ({ rows: [], total: 0 }));
  const platformName = (p: string) => (isMessageKey(`platform.${p}`) ? t(`platform.${p}` as MessageKey) : p);
  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title={t('ar.visitors.title')} description={t('ar.visitors.desc')} />
      <AnalyticsNav active="/admin/analytics/visitors" query={query} />
      <FilterBar
        action="/admin/analytics/visitors"
        period={period}
        filters={filters}
        options={options}
        extra={
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="converted" value="1" defaultChecked={onlyConverted} /> {t('ar.onlyConverted')}
          </label>
        }
      />
      <ReportTable
        caption={t('ar.visitors.table')}
        head={[t('ar.visitor'), t('ar.firstSource'), t('an.k.sessions'), t('ar.views'), t('ar.clicks'), t('ar.lastSeen'), t('ar.device'), t('ar.result')]}
        rows={rows.map((r) => [
          <Link key="v" href={`/admin/analytics/visitors/${encodeURIComponent(r.visitorId)}`} className="font-semibold text-brand-ink hover:underline">
            {t('ar.visitorN', { id: r.visitorId.slice(-6).toUpperCase() })}
          </Link>,
          `${platformName(r.platform)}${r.campaign ? ` · ${r.campaign}` : ''}`,
          f.number(r.sessions),
          f.number(r.pageViews),
          f.number(r.clicks),
          f.dateTime(r.lastSeen),
          r.device ? t(`ar.device.${r.device}` as MessageKey) : '—',
          r.converted ? <Badge key="c" className="bg-green-100 text-green-800">{t('ar.converted')}</Badge> : '—',
        ])}
        empty={t('ar.empty')}
      />
      <Pagination basePath="/admin/analytics/visitors" params={sp} page={page} pages={Math.max(1, Math.ceil(total / 50))} total={total} />
    </div>
  );
}
