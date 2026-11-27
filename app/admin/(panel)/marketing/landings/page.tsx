import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, cardClass, EmptyState, inputClass, labelClass, linkButtonClass, PageHeader } from '@/components/admin/ui';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { getSiteUrl } from '@/lib/env';
import { landingPath } from '@/lib/landing/blocks';
import { createLandingAction, deleteLandingAction, duplicateLandingAction } from '../actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.landings') };
}
export const dynamic = 'force-dynamic';

export default async function LandingsPage() {
  await requirePermission('marketing:manage');
  const { t, f } = await getAdminI18n();
  const rows = await prisma.landingPage.findMany({
    orderBy: { updatedAt: 'desc' },
    select: { id: true, slug: true, locale: true, title: true, isPublished: true, indexable: true, updatedAt: true },
  });
  const site = getSiteUrl();

  return (
    <div className="max-w-5xl space-y-8">
      <PageHeader
        title={t('nav.landings')}
        description={t('le.description')}
        actions={
          <Link href="/admin/analytics/landings" className={linkButtonClass}>
            {t('le.toReport')}
          </Link>
        }
      />

      <section className={cardClass} aria-labelledby="le-new">
        <h2 id="le-new" className="mb-3 text-lg font-bold">
          {t('le.new')}
        </h2>
        <ActionForm action={createLandingAction} className="grid items-end gap-3 md:grid-cols-[2fr_2fr_1fr_1.4fr_auto]">
          <div>
            <label htmlFor="le-title" className={labelClass}>
              {t('le.title')}
            </label>
            <input id="le-title" name="title" required minLength={2} maxLength={120} className={inputClass} placeholder={t('le.title.ph')} />
          </div>
          <div>
            <label htmlFor="le-slug" className={labelClass}>
              {t('le.slug')}
            </label>
            <div className="flex items-center gap-1">
              <span className="text-sm text-text-secondary">/</span>
              <input id="le-slug" name="slug" required pattern="[a-z0-9][a-z0-9-]{1,59}" className={inputClass} placeholder="podcast-shymkent" autoComplete="off" spellCheck={false} />
            </div>
          </div>
          <div>
            <label htmlFor="le-locale" className={labelClass}>
              {t('le.locale')}
            </label>
            <select id="le-locale" name="locale" className={inputClass} defaultValue="ru">
              <option value="ru">Русский</option>
              <option value="kk">Қазақша</option>
            </select>
          </div>
          <div>
            <label htmlFor="le-template" className={labelClass}>
              {t('le.template')}
            </label>
            <select id="le-template" name="template" className={inputClass} defaultValue="starter">
              <option value="starter">{t('le.template.starter')}</option>
              <option value="blank">{t('le.template.blank')}</option>
            </select>
          </div>
          <SubmitButton>{t('le.create')}</SubmitButton>
        </ActionForm>
        <p className="mt-2 text-xs text-text-secondary">{t('le.slug.hint')}</p>
      </section>

      <section className={cardClass} aria-labelledby="le-list">
        <h2 id="le-list" className="mb-3 text-lg font-bold">
          {t('le.list')}
        </h2>
        {rows.length === 0 ? (
          <EmptyState>{t('le.empty')}</EmptyState>
        ) : (
          <ul className="divide-y divide-border-light">
            {rows.map((r) => {
              const path = landingPath(r.slug, r.locale);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="landing-row">
                  <div className="min-w-0">
                    <Link href={`/admin/marketing/landings/${r.id}`} className="font-semibold text-brand-ink hover:underline">
                      {r.title}
                    </Link>{' '}
                    {r.isPublished ? <Badge className="bg-green-100 text-green-800">{t('le.published')}</Badge> : <Badge className="bg-gray-100 text-gray-700">{t('le.draft')}</Badge>}{' '}
                    {r.isPublished && !r.indexable && <Badge className="bg-amber-50 text-amber-900">noindex</Badge>}
                    <div className="mt-0.5 text-xs text-text-secondary">
                      <code>{site ? `${site}${path}` : path}</code> · {r.locale === 'kk' ? 'Қазақша' : 'Русский'} · {t('le.updated', { at: f.dateTime(r.updatedAt) })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/marketing/landings/${r.id}`} className={linkButtonClass}>
                      {t('le.edit')}
                    </Link>
                    <a href={r.isPublished ? path : `${r.locale === 'kk' ? '/kk' : ''}/lp-preview/${r.id}`} target="_blank" rel="noopener" className={linkButtonClass}>
                      {r.isPublished ? t('le.open') : t('le.preview')}
                    </a>
                    <ActionForm action={duplicateLandingAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton variant="secondary">{t('le.duplicate')}</SubmitButton>
                    </ActionForm>
                    <ActionForm action={deleteLandingAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton variant="danger" confirm={t('le.deleteConfirm', { name: r.title })}>
                        {t('common.delete')}
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
