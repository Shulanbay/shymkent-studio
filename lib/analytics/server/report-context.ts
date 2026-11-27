import 'server-only';
import { previousPeriod, resolvePeriod } from '@/lib/admin/metrics';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { logAnalyticsView } from './access-log';
import { filterOptions, lookbackStart, parseFilters } from './reports';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { studioDayRange, todayInStudio } from '@/lib/time';

/** Common start of every analytics report page: access check, period, filters, translations. */
export async function reportContext(sp: Record<string, string | undefined>) {
  const user = await requirePermission('analytics:view');
  const { t, f, locale } = await getAdminI18n();
  const period = resolvePeriod(sp);
  const prev = previousPeriod(period);
  const filters = parseFilters(sp);
  await logAnalyticsView(prisma, user, 'dashboard');
  const options = await filterOptions(prisma, studioDayRange(lookbackStart(todayInStudio())).start).catch(() => ({ platforms: [], campaigns: [], sources: [] }));
  const query = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && ['period', 'from', 'to', 'platform', 'campaign', 'source', 'item'].includes(k)) as [string, string][]).toString();
  return { user, t, f, locale, period, prev, filters, options, query };
}
