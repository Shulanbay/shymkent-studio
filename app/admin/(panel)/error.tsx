'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useAdminI18n } from '@/components/admin/i18n/AdminI18nProvider';

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useAdminI18n();
  useEffect(() => {
    console.error('[admin] render error', error.digest ?? '');
  }, [error]);
  return (
    <div className="max-w-xl bg-white border border-border-light rounded-card p-6 md:p-8" role="alert">
      <h1 className="text-2xl font-bold mb-2">{t('error.title')}</h1>
      <p className="text-text-secondary mb-2">{t('error.text')}</p>
      {error.digest && (
        <p className="text-xs text-text-secondary mb-6">
          {t('error.code')} <code>{error.digest}</code>
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand">
          {t('error.retry')}
        </button>
        <Link href="/admin" className="px-4 py-2 rounded-xl text-sm font-semibold border border-border-light bg-white">
          {t('error.home')}
        </Link>
      </div>
    </div>
  );
}
