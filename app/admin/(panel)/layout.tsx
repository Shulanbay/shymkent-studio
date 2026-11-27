import { logoutAction } from '@/app/admin/actions';
import { AdminNav } from '@/components/admin/AdminNav';
import { LanguageSwitcher } from '@/components/admin/i18n/LanguageSwitcher';
import type { MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { hasPermission, type Permission } from '@/lib/auth/permissions';
import { requireUser } from '@/lib/auth/session';

// Sections are shown only to roles that may open them; every page re-checks the permission on the server.
const NAV: { href: string; label: MessageKey; permission?: Permission }[] = [
  { href: '/admin', label: 'nav.overview', permission: 'dashboard:view' },
  { href: '/admin/leads', label: 'nav.leads', permission: 'leads:view' },
  { href: '/admin/bookings', label: 'nav.bookings', permission: 'bookings:view' },
  { href: '/admin/calendar', label: 'nav.calendar', permission: 'calendar:view' },
  // The ledger (all clients' payments) is for roles that handle money; OPERATOR/EDITOR see payment status on their bookings/tasks only.
  { href: '/admin/payments', label: 'nav.payments', permission: 'payments:manage' },
  { href: '/admin/production', label: 'nav.production', permission: 'production:view' },
  { href: '/admin/tours', label: 'nav.tours', permission: 'tours:view' },
  { href: '/admin/clients', label: 'nav.clients', permission: 'clients:view' },
  { href: '/admin/analytics', label: 'nav.analytics', permission: 'analytics:view' },
  { href: '/admin/marketing/landings', label: 'nav.landings', permission: 'marketing:manage' },
  { href: '/admin/marketing', label: 'nav.marketing', permission: 'marketing:manage' },
  { href: '/admin/integrations', label: 'nav.integrations', permission: 'integrations:view' },
  { href: '/admin/users', label: 'nav.users', permission: 'users:manage' },
  { href: '/admin/settings', label: 'nav.settings', permission: 'settings:view' },
  { href: '/admin/account', label: 'nav.account' },
];

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { t } = await getAdminI18n();
  const items = NAV.filter((item) => !item.permission || hasPermission(user.role, item.permission)).map(({ href, label }) => ({ href, label: t(label) }));

  return (
    <div className="md:flex min-h-screen">
      <aside className="bg-black text-white md:w-60 md:min-h-screen md:flex md:flex-col p-4 gap-6">
        <div className="flex items-center gap-3 mb-4 md:mb-6">
          <div className="w-8 h-8 bg-brand-gradient rounded-lg flex items-center justify-center" aria-hidden="true">
            <span className="text-white font-bold">◉</span>
          </div>
          <span className="font-bold text-sm">{t('shell.brand')}</span>
          <div className="ml-auto md:hidden">
            <LanguageSwitcher />
          </div>
        </div>
        <AdminNav items={items} />
        <div className="mt-4 md:mt-auto pt-4 border-t border-gray-800 text-sm">
          <p className="font-semibold truncate">{user.name}</p>
          <p className="text-gray-400 text-xs mb-3">{t(`role.${user.role}`)}</p>
          <form action={logoutAction}>
            <button
              type="submit"
              className="text-gray-300 hover:text-white underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong rounded"
            >
              {t('shell.logout')}
            </button>
          </form>
        </div>
      </aside>
      <div className="flex-1 min-w-0">
        <div className="hidden md:flex justify-end px-8 pt-4" data-testid="admin-topbar">
          <div className="rounded-xl bg-bg-light">
            <LanguageSwitcher tone="light" />
          </div>
        </div>
        <main className="p-4 md:p-8 md:pt-4 min-w-0">{children}</main>
      </div>
    </div>
  );
}
