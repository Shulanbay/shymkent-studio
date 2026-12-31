'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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

export function AdminNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { t } = useAdminI18n();
  // The most specific existing route wins (e.g. Services within Settings).
  const matches = (href: string) => href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);
  const activeHref = items.filter((i) => matches(i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={t('shell.navLabel')} className="min-w-0 md:mb-4">
      <ul className="flex flex-col gap-1">
        {items.map((item, index) => {
          const active = activeHref === item.href;
          const firstSecondary = index > 0 && item.group === 'secondary' && items[index - 1].group !== 'secondary';
          return (
            <li key={item.href} className={firstSecondary ? 'mt-3 pt-3 border-t border-slate-700' : undefined}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm leading-5 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${active ? 'bg-[#2563eb] text-white font-semibold' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}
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

/** Native modal dialog provides the keyboard focus trap and Escape handling. */
export function AdminMobileNav({ items, footer }: { items: NavItem[]; footer: ReactNode }) {
  const { t } = useAdminI18n();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuScroll = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  function closeMenu() {
    if (dialog.current?.open) dialog.current.close();
  }
  function openMenu() {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    // Start from the six primary sections on every opening, even if staff
    // previously scrolled to the bottom of the longer secondary list.
    if (menuScroll.current) menuScroll.current.scrollTop = 0;
    setOpen(true);
  }

  // Navigation, including browser Back/Forward, closes the drawer.
  useEffect(() => {
    if (dialog.current?.open) dialog.current.close();
  }, [pathname]);

  // Don't keep a modal/focus trap open if the viewport switches to desktop.
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => {
      if (media.matches && dialog.current?.open) dialog.current.close();
    };
    media.addEventListener('change', closeOnDesktop);
    return () => media.removeEventListener('change', closeOnDesktop);
  }, []);

  return (
    <div className="md:hidden shrink-0">
      <button
        ref={trigger}
        type="button"
        data-testid="admin-mobile-menu"
        aria-label={t('shell.openMenu')}
        title={t('shell.openMenu')}
        aria-expanded={open}
        aria-controls="admin-mobile-drawer"
        aria-haspopup="dialog"
        className="size-10 grid place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
        onClick={openMenu}
      >
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      <dialog
        id="admin-mobile-drawer"
        ref={dialog}
        aria-label={t('shell.navLabel')}
        className="admin-mobile-drawer"
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeMenu();
        }}
      >
        <div className="flex items-center gap-3 px-4 py-4 border-b border-slate-700 shrink-0">
          <div className="size-9 shrink-0 bg-[#2563eb] rounded-lg grid place-items-center text-sm font-bold" aria-hidden="true">S</div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm truncate">Shymkent Studio</p>
            <p className="text-xs text-slate-400">{t('shell.workspace')}</p>
          </div>
          <button
            autoFocus
            type="button"
            aria-label={t('shell.closeMenu')}
            title={t('shell.closeMenu')}
            className="size-10 grid place-items-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
            onClick={closeMenu}
          >
            <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div ref={menuScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3" data-testid="admin-mobile-nav-scroll">
          <AdminNav items={items} onNavigate={closeMenu} />
        </div>
        <div className="shrink-0 border-t border-slate-700 px-4 py-3">{footer}</div>
      </dialog>
    </div>
  );
}
