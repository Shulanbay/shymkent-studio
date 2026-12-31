import type { MessageKey } from '@/lib/admin-i18n';
import { hasPermission, type Permission, type Role } from '@/lib/auth/permissions';

export interface AdminNavRoute {
  href: string;
  label: MessageKey;
  permission?: Permission;
  group: 'primary' | 'secondary';
}

// These are existing routes. Role checks here mirror each page's server-side authorization.
const NAV: AdminNavRoute[] = [
  { href: '/admin', label: 'nav.overview', permission: 'dashboard:view', group: 'primary' },
  { href: '/admin/bookings', label: 'nav.bookings', permission: 'bookings:view', group: 'primary' },
  { href: '/admin/clients', label: 'nav.clients', permission: 'clients:view', group: 'primary' },
  { href: '/admin/settings/catalog', label: 'nav.services', permission: 'settings:view', group: 'primary' },
  { href: '/admin/payments', label: 'nav.payments', permission: 'payments:manage', group: 'primary' },
  { href: '/admin/settings', label: 'nav.settings', permission: 'settings:view', group: 'primary' },
  { href: '/admin/leads', label: 'nav.leads', permission: 'leads:view', group: 'secondary' },
  { href: '/admin/calendar', label: 'nav.calendar', permission: 'calendar:view', group: 'secondary' },
  { href: '/admin/production', label: 'nav.production', permission: 'production:view', group: 'secondary' },
  { href: '/admin/tours', label: 'nav.tours', permission: 'tours:view', group: 'secondary' },
  { href: '/admin/analytics', label: 'nav.analytics', permission: 'analytics:view', group: 'secondary' },
  { href: '/admin/marketing/landings', label: 'nav.landings', permission: 'marketing:manage', group: 'secondary' },
  { href: '/admin/marketing', label: 'nav.marketing', permission: 'marketing:manage', group: 'secondary' },
  { href: '/admin/integrations', label: 'nav.integrations', permission: 'integrations:view', group: 'secondary' },
  { href: '/admin/users', label: 'nav.users', permission: 'users:manage', group: 'secondary' },
  { href: '/admin/account', label: 'nav.account', group: 'secondary' },
];

export function getAdminNav(role: Role): AdminNavRoute[] {
  return NAV.filter((item) => !item.permission || hasPermission(role, item.permission));
}
