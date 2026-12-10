import Link from 'next/link';
import type { MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { hasPermission } from '@/lib/auth/permissions';
import { requireUser } from '@/lib/auth/session';

const REPORT_TABS: { href: string; label: MessageKey }[] = [
  { href: '/admin/analytics', label: 'ar.tab.overview' },
  { href: '/admin/analytics#booking-funnel', label: 'ar.tab.funnel' },
  { href: '/admin/analytics#campaigns', label: 'ar.tab.campaigns' },
  { href: '/admin/analytics/buttons', label: 'ar.tab.buttons' },
  { href: '/admin/analytics/pages', label: 'ar.tab.pages' },
  { href: '/admin/analytics/visitors', label: 'ar.tab.visitors' },
  { href: '/admin/analytics/landings', label: 'ar.tab.landings' },
];

/** Tabs of the analytics section; the period and filters (query string) travel along. */
export async function AnalyticsNav({ active, query = '' }: { active: string; query?: string }) {
  const { t } = await getAdminI18n();
  const user = await requireUser();
  const tabs: { href: string; label: MessageKey }[] = [
    ...REPORT_TABS,
    ...(hasPermission(user.role, 'analytics:manage') ? [{ href: '/admin/analytics/spend', label: 'an.spend' as MessageKey }] : []),
    ...(hasPermission(user.role, 'marketing:manage')
      ? [
          { href: '/admin/marketing/landings', label: 'nav.landings' as MessageKey },
          { href: '/admin/marketing', label: 'nav.tracking' as MessageKey },
        ]
      : []),
    { href: '/admin/analytics/diagnostics', label: 'an.diagnostics' },
  ];
  return (
    <nav aria-label={t('ar.tabs')} className="-mx-1 flex gap-1 overflow-x-auto border-b border-border-light pb-px [scrollbar-width:thin]">
      {tabs.map((tab) => {
        const [baseHref, hash] = tab.href.split('#');
        const on = baseHref === active && !hash;
        const keepsQuery = baseHref.startsWith('/admin/analytics') && !baseHref.endsWith('/diagnostics') && !baseHref.endsWith('/spend');
        const href = keepsQuery && query ? `${baseHref}?${query}${hash ? `#${hash}` : ''}` : tab.href;
        return (
          <Link
            key={tab.href}
            href={href}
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
