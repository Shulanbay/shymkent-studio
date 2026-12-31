'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { setAdminLocaleAction } from '@/app/admin/locale-actions';
import { LOCALE_NAMES, LOCALE_SHORT, type AdminLocale } from '@/lib/admin-i18n/config';
import { useAdminI18n } from './AdminI18nProvider';

/** RU · EN · KK. Saves the choice and re-renders the same page (same URL, filters and period). */
export function LanguageSwitcher({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const { locale, t } = useAdminI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const base = tone === 'dark' ? 'text-slate-300 hover:text-white hover:bg-slate-800' : 'text-slate-600 hover:text-slate-900 hover:bg-white';
  const active = 'bg-[#2563eb] text-white shadow-sm';
  return (
    <div role="group" aria-label={t('lang.label')} aria-busy={pending} className="inline-flex items-center gap-1 rounded-lg p-0.5 border border-slate-200 bg-slate-50" data-testid="admin-language">
      {(['ru', 'en', 'kk'] as const satisfies readonly AdminLocale[]).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          title={LOCALE_NAMES[l]}
          aria-label={LOCALE_NAMES[l]}
          aria-pressed={l === locale}
          disabled={pending}
          onClick={() => {
            if (l === locale) return;
            start(async () => {
              await setAdminLocaleAction(l);
              router.refresh();
            });
          }}
          className={`min-w-[2.5rem] rounded-lg px-2 py-1.5 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong disabled:opacity-60 ${l === locale ? active : base}`}
        >
          {LOCALE_SHORT[l]}
        </button>
      ))}
    </div>
  );
}
