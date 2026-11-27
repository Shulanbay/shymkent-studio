import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { FilterBar } from '@/components/admin/analytics/FilterBar';
import { ReportTable } from '@/components/admin/analytics/ReportTable';
import { inputClass, PageHeader } from '@/components/admin/ui';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { buttonTable } from '@/lib/analytics/server/reports-detail';
import { reportContext } from '@/lib/analytics/server/report-context';
import { prisma } from '@/lib/db';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('ar.tab.buttons') };
}
export const dynamic = 'force-dynamic';

export default async function ButtonsReport(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await props.searchParams;
  const { t, f, period, filters, options, query } = await reportContext(sp);
  const path = sp.path && /^\/[\w/-]{0,200}$/.test(sp.path) ? sp.path : undefined;
  const rows = await buttonTable(prisma, period, filters, { path }).catch(() => []);
  const paths = [...new Set(rows.map((r) => r.path))].sort();
  const totals = rows.reduce((a, r) => ({ clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions }), { clicks: 0, impressions: 0 });
  return (
    <div className="max-w-7xl space-y-6">
      <PageHeader title={t('ar.buttons.title')} description={t('ar.buttons.desc')} />
      <AnalyticsNav active="/admin/analytics/buttons" query={query} />
      <FilterBar
        action="/admin/analytics/buttons"
        period={period}
        filters={filters}
        options={options}
        extra={
          <div>
            <label htmlFor="fb-path" className="mb-1 block text-xs font-semibold">
              {t('ar.page')}
            </label>
            <select id="fb-path" name="path" defaultValue={path ?? ''} className={inputClass}>
              <option value="">{t('common.all')}</option>
              {(path && !paths.includes(path) ? [path, ...paths] : paths).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        }
      />
      <p className="text-sm text-text-secondary">{t('ar.buttons.totals', { clicks: f.number(totals.clicks), impressions: f.number(totals.impressions) })}</p>
      <ReportTable
        caption={t('ar.buttons.table')}
        note={t('ar.buttons.note')}
        head={[t('ar.button'), t('ar.page'), t('ar.seen'), t('ar.clicks'), t('ar.clickers'), t('ar.ctr')]}
        rows={rows.map((r) => [
          <span key="b">
            <span className="font-semibold">{r.label || r.buttonId}</span>
            <br />
            <code className="text-xs text-text-secondary">{r.buttonId}</code>
          </span>,
          <code key="p" className="text-xs break-all">
            {r.path}
          </code>,
          f.number(r.seenSessions),
          f.number(r.clicks),
          f.number(r.clickVisitors),
          r.ctr === null ? '—' : f.percent(r.ctr),
        ])}
        empty={t('ar.empty')}
      />
    </div>
  );
}
