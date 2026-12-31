import { logoutAction } from '@/app/admin/actions';
import { AdminNav, AdminMobileNav } from '@/components/admin/AdminNav';
import { LanguageSwitcher } from '@/components/admin/i18n/LanguageSwitcher';
import { getAdminNav } from '@/lib/admin/navigation';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { requireUser } from '@/lib/auth/session';

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { t } = await getAdminI18n();
  const items = getAdminNav(user.role).map(({ href, label, group }) => ({ href, label: t(label), group }));

  return (
    <div className="grid min-h-screen grid-cols-1 content-start md:grid-cols-[240px_minmax(0,1fr)] md:grid-rows-[auto_1fr]">
      <a href="#admin-content" className="skip-link">{t('shell.skip')}</a>
      <aside className="hidden min-w-0 bg-[#111827] text-white md:col-start-1 md:row-start-1 md:row-span-2 md:sticky md:top-0 md:h-screen md:flex md:flex-col md:overflow-y-auto md:p-4">
        <div className="hidden md:flex items-center gap-3 mb-6 px-2 pt-1">
          <div className="w-9 h-9 shrink-0 bg-[#2563eb] rounded-lg grid place-items-center text-sm font-bold" aria-hidden="true">S</div>
          <div className="min-w-0">
            <p className="font-semibold text-sm truncate">Shymkent Studio</p>
            <p className="text-xs text-slate-400">{t('shell.workspace')}</p>
          </div>
        </div>
        <AdminNav items={items} />
        <div className="hidden md:block md:mt-auto pt-4 border-t border-slate-700 text-sm">
          <p className="font-semibold truncate">{user.name}</p>
          <p className="text-slate-400 text-xs mb-3 break-words">{t(`role.${user.role}`)}</p>
          <form action={logoutAction}>
            <button type="submit" className="text-slate-300 hover:text-white underline-offset-4 hover:underline rounded">{t('shell.logout')}</button>
          </form>
        </div>
      </aside>
      <header className="row-start-1 md:col-start-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 md:px-8 py-3 min-w-0" data-testid="admin-topbar">
        <div className="flex items-center gap-2 min-w-0">
          <AdminMobileNav items={items} footer={
            <div className="text-sm">
              <p className="font-semibold truncate">{user.name}</p>
              <p className="text-slate-400 text-xs mb-2 break-words">{t(`role.${user.role}`)}</p>
              <form action={logoutAction}>
                <button type="submit" className="text-slate-300 hover:text-white underline-offset-4 hover:underline rounded">{t('shell.logout')}</button>
              </form>
            </div>
          } />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Shymkent Studio</p>
            <p className="text-xs text-text-secondary">{t('shell.workspace')}</p>
          </div>
        </div>
        <LanguageSwitcher tone="light" />
      </header>
      <main id="admin-content" tabIndex={-1} className="row-start-2 md:col-start-2 p-4 md:p-8 min-w-0">{children}</main>
    </div>
  );
}
