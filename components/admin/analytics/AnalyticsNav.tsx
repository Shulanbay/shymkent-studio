import Link from 'next/link';
import type { MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';

const TABS: { href: string; label: MessageKey }[] = [
  { href: '/admin/analytics', label: 'ar.tab.overview' },
  { href: '/admin/analytics/buttons', label: 'ar.tab.buttons' },
  { href: '/admin/analytics/pages', label: 'ar.tab.pages' },
  { href: '/admin/analytics/visitors', label: 'ar.tab.visitors' },
  { href: '/admin/analytics/landings', label: 'ar.tab.landings' },
  { href: '/admin/analytics/diagnostics', label: 'an.diagnostics' },
];

/** Tabs of the analytics section; the period and filters (query string) travel along. */
export async function AnalyticsNav({ active, query = '' }: { active: string; query?: string }) {
  const { t } = await getAdminI18n();
  return (
    <nav aria-label={t('ar.tabs')} className="-mx-1 flex gap-1 overflow-x-auto border-b border-border-light pb-px">
      {TABS.map((tab) => {
        const on = tab.href === active;
        return (
          <Link
            key={tab.href}
            href={`${tab.href}${query && !tab.href.endsWith('diagnostics') ? `?${query}` : ''}`}
            aria-current={on ? 'page' : undefined}
            className={`whitespace-nowrap rounded-t-lg px-3 py-2 text-sm ${on ? 'border-b-2 border-brand-strong font-semibold text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}
          >
            {t(tab.label)}
          </Link>
        );
      })}
    </nav>
  );
}
