import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/admin/ActionForm';
import { LandingEditor } from '@/components/admin/marketing/LandingEditor';
import { Badge, PageHeader } from '@/components/admin/ui';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { getSiteUrl } from '@/lib/env';
import { toView } from '@/lib/landing/store';
import { ROOM_CONTENT } from '@/lib/rooms-content';
import { saveLandingAction } from '../../actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('le.editTitle') };
}
export const dynamic = 'force-dynamic';

/** Photos of the site offered in the image fields (any /images/… or https URL also works). */
const SITE_IMAGES = ROOM_CONTENT.flatMap((r) => r.images);

export default async function LandingEditPage(props: { params: Promise<{ id: string }> }) {
  await requirePermission('marketing:manage');
  const { id } = await props.params;
  const { t, f } = await getAdminI18n();
  const row = await prisma.landingPage.findUnique({ where: { id } });
  if (!row) notFound();
  const v = toView(row);

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <Link href="/admin/marketing/landings" className="text-sm text-text-secondary hover:underline">
          ← {t('nav.landings')}
        </Link>
      </div>
      <PageHeader
        title={v.title}
        description={t('le.updated', { at: f.dateTime(v.updatedAt) })}
        actions={v.isPublished ? <Badge className="bg-green-100 text-green-800">{t('le.published')}</Badge> : <Badge className="bg-gray-100 text-gray-700">{t('le.draft')}</Badge>}
      />
      <ActionForm action={saveLandingAction}>
        <LandingEditor
          id={v.id}
          images={SITE_IMAGES}
          siteUrl={getSiteUrl()}
          initial={{ title: v.title, slug: v.slug, locale: v.locale, metaDescription: v.metaDescription, isPublished: v.isPublished, indexable: v.indexable, blocks: v.blocks, scripts: v.scripts }}
        />
      </ActionForm>
    </div>
  );
}
