import Link from 'next/link';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('forbidden.title') };
}

export default async function ForbiddenPage() {
  const { t } = await getAdminI18n();
  return (
    <div className="max-w-lg">
      <h1 className="text-2xl font-bold mb-3">{t('forbidden.title')}</h1>
      <p className="text-text-secondary mb-6">{t('forbidden.text')}</p>
      <Link href="/admin" className="text-brand-ink font-semibold hover:underline">
        {t('forbidden.back')}
      </Link>
    </div>
  );
}
