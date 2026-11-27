import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { FilterBar } from '@/components/admin/analytics/FilterBar';
import { ReportTable } from '@/components/admin/analytics/ReportTable';
import { PageHeader } from '@/components/admin/ui';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { pageTable } from '@/lib/analytics/server/reports-detail';
import { reportContext } from '@/lib/analytics/server/report-context';
import { prisma } from '@/lib/db';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('ar.tab.pages') };
}
export const dynamic = 'force-dynamic';

function Bar({ value }: { value: number | null }) {
  if (value === null) return <span>—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-block h-2 w-16 overflow-hidden rounded-full bg-bg-light" aria-hidden="true">
        <span className="block h-2 bg-brand-gradient" style={{ width: `${Math.min(100, value)}%` }} />
      </span>
      {value}%
    </span>
  );
}

export default async function PagesReport(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await props.searchParams;
  const { t, f, period, filters, options, query } = await reportContext(sp);
  const rows = await pageTable(prisma, period, filters).catch(() => []);
  const secs = (s: number | null) => (s === null ? '—' : s < 60 ? t('ar.sec', { n: s }) : t('ar.minSec', { m: Math.floor(s / 60), s: s % 60 }));
  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title={t('ar.pages.title')} description={t('ar.pages.desc')} />
      <AnalyticsNav active="/admin/analytics/pages" query={query} />
      <FilterBar action="/admin/analytics/pages" period={period} filters={filters} options={options} />
      <ReportTable
        caption={t('ar.pages.table')}
        note={t('ar.pages.note')}
        head={[t('ar.page'), t('ar.views'), t('ar.visitors'), t('ar.entrances'), t('ar.exitRate'), t('ar.avgTime'), t('ar.avgScroll'), t('ar.read50'), t('ar.read90'), t('ar.withRequest')]}
        rows={rows.map((r) => [
          <a key="p" href={`/admin/analytics/buttons?${query ? `${query}&` : ''}path=${encodeURIComponent(r.path)}`} className="text-brand-ink hover:underline">
            <code className="text-xs break-all">{r.path}</code>
          </a>,
          f.number(r.views),
          f.number(r.visitors),
          f.number(r.entrances),
          r.exitRate === null ? '—' : f.percent(r.exitRate),
          secs(r.avgSeconds),
          <Bar key="s" value={r.avgScroll} />,
          r.reached50 === null ? '—' : f.percent(r.reached50),
          r.reached90 === null ? '—' : f.percent(r.reached90),
          f.number(r.converted),
        ])}
        empty={t('ar.empty')}
      />
    </div>
  );
}
