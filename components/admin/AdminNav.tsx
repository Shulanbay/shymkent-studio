'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAdminI18n } from './i18n/AdminI18nProvider';

export interface NavItem {
  href: string;
  label: string;
}

export function AdminNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const { t } = useAdminI18n();
  return (
    <nav aria-label={t('shell.navLabel')}>
      <ul className="flex md:flex-col gap-1 overflow-x-auto">
        {items.map((item) => {
          const active = item.href === '/admin' ? pathname === '/admin' : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`block whitespace-nowrap px-3 py-2 rounded-xl text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong ${
                  active ? 'bg-brand-gradient text-on-brand font-semibold' : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
