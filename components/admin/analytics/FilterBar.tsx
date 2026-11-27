import Link from 'next/link';
import { cardClass, inputClass } from '@/components/admin/ui';
import { isMessageKey, type MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import type { Period } from '@/lib/admin/metrics';
import type { AnalyticsFilters } from '@/lib/analytics/server/reports';

const PERIODS = ['today', 'yesterday', '7d', '30d', 'month', 'prev_month', 'custom'] as const;

/** Period + platform / campaign / source filter (GET form, so the URL is shareable). */
export async function FilterBar({
  action,
  period,
  filters,
  options,
  extra,
}: {
  action: string;
  period: Period;
  filters: AnalyticsFilters;
  options: { platforms: string[]; campaigns: string[]; sources: string[] };
  extra?: React.ReactNode;
}) {
  const { t } = await getAdminI18n();
  const withActive = (list: string[], v?: string) => (v && !list.includes(v) ? [v, ...list] : list);
  const platformName = (p: string) => (isMessageKey(`platform.${p}`) ? t(`platform.${p}` as MessageKey) : p);
  return (
    <form method="get" action={action} className={`${cardClass} grid gap-3 sm:grid-cols-2 lg:grid-cols-6`} aria-label={t('an.filters')}>
      <div className="lg:col-span-1">
        <label htmlFor="fb-period" className="mb-1 block text-xs font-semibold">
          {t('an.f.period')}
        </label>
        <select id="fb-period" name="period" defaultValue={period.key} className={inputClass}>
          {PERIODS.map((v) => (
            <option key={v} value={v}>
              {t(`period.${v}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:col-span-2">
        <div className="min-w-0">
          <label htmlFor="fb-from" className="mb-1 block text-xs font-semibold">
            {t('an.f.from')}
          </label>
          <input id="fb-from" type="date" name="from" defaultValue={period.key === 'custom' ? period.firstDay : ''} className={inputClass} />
        </div>
        <div className="min-w-0">
          <label htmlFor="fb-to" className="mb-1 block text-xs font-semibold">
            {t('an.f.to')}
          </label>
          <input id="fb-to" type="date" name="to" defaultValue={period.key === 'custom' ? period.lastDay : ''} className={inputClass} />
        </div>
      </div>
      <div>
        <label htmlFor="fb-platform" className="mb-1 block text-xs font-semibold">
          {t('an.f.platform')}
        </label>
        <select id="fb-platform" name="platform" defaultValue={filters.platform ?? ''} className={inputClass}>
          <option value="">{t('common.all')}</option>
          {withActive(options.platforms, filters.platform).map((p) => (
            <option key={p} value={p}>
              {platformName(p)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="fb-campaign" className="mb-1 block text-xs font-semibold">
          {t('an.f.campaign')}
        </label>
        <select id="fb-campaign" name="campaign" defaultValue={filters.campaign ?? ''} className={inputClass}>
          <option value="">{t('common.all')}</option>
          {withActive(options.campaigns, filters.campaign).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="fb-source" className="mb-1 block text-xs font-semibold">
          {t('an.f.source')}
        </label>
        <select id="fb-source" name="source" defaultValue={filters.source ?? ''} className={inputClass}>
          <option value="">{t('common.all')}</option>
          {withActive(options.sources, filters.source).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      {extra}
      <div className="flex flex-wrap items-end gap-2 lg:col-span-6">
        <button type="submit" className="btn-primary !min-h-[40px] !py-2 text-sm">
          {t('common.apply')}
        </button>
        <Link href={action} className="text-sm underline underline-offset-2">
          {t('common.reset')}
        </Link>
      </div>
    </form>
  );
}
