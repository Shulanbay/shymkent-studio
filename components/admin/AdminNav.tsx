'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useAdminI18n } from './i18n/AdminI18nProvider';

export interface NavItem {
  href: string;
  label: string;
  group: 'primary' | 'secondary';
}

const ICONS: Record<string, React.ReactNode> = {
  '/admin': <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  '/admin/bookings': <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4m8-4v4M3 11h18m-12 4h6" /></>,
  '/admin/clients': <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2" /></>,
  '/admin/settings/catalog': <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 9h8m-8 6h8" /></>,
  '/admin/payments': <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18m-14 5h3" /></>,
  '/admin/settings': <><path d="M4 7h16M4 12h16M4 17h16" /><circle cx="9" cy="7" r="2" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none" /><circle cx="8" cy="17" r="2" fill="currentColor" stroke="none" /></>,
};

export function AdminNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const listRef = useRef<HTMLUListElement>(null);
  const { t } = useAdminI18n();
  // The most specific existing route wins (e.g. Services within Settings).
  const matches = (href: string) => href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);
  const activeHref = items.filter((i) => matches(i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  // Keep the current section visible in the horizontal mobile navigation,
  // without scrolling the page itself.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLAnchorElement>('[aria-current="page"]');
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    const listRect = list.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (activeRect.left < listRect.left) list.scrollLeft -= listRect.left - activeRect.left;
    else if (activeRect.right > listRect.right) list.scrollLeft += activeRect.right - listRect.right;
  }, [activeHref]);
  return (
    <nav aria-label={t('shell.navLabel')} className="min-w-0 md:mb-4">
      <ul ref={listRef} className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible pb-1 md:pb-0">
        {items.map((item, index) => {
          const active = activeHref === item.href;
          const firstSecondary = index > 0 && item.group === 'secondary' && items[index - 1].group !== 'secondary';
          return (
            <li key={item.href} className={firstSecondary ? 'md:mt-3 md:pt-3 md:border-t md:border-slate-700' : undefined}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 whitespace-nowrap md:whitespace-normal px-3 py-2 rounded-lg text-sm leading-5 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${active ? 'bg-[#2563eb] text-white font-semibold' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}
              >
                <svg aria-hidden="true" className="shrink-0" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  {ICONS[item.href] ?? <><circle cx="12" cy="12" r="2.5" /><circle cx="12" cy="12" r="8" /></>}
                </svg>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
