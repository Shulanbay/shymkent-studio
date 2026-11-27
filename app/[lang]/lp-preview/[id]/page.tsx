import type { Metadata } from 'next';
import { LandingBlocks } from '@/components/landing/LandingBlocks';
import { NotFoundContent } from '@/components/site/NotFoundContent';
import { hasPermission } from '@/lib/auth/permissions';
import { getCurrentUser } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { toView } from '@/lib/landing/store';

// Preview of a landing page (also unpublished) for staff who manage landing pages.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } };

export default async function LandingPreviewPage(props: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await props.params;
  if (!user || !hasPermission(user.role, 'marketing:manage')) return <NotFoundContent />;
  const row = await prisma.landingPage.findUnique({ where: { id } });
  if (!row) return <NotFoundContent />;
  const page = toView(row);
  return (
    <>
      <p className="sticky top-[var(--header-height)] z-40 bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-900">
        {page.locale === 'kk' ? 'Алдын ала қарау' : 'Предпросмотр'} · {page.isPublished ? (page.locale === 'kk' ? 'жарияланған' : 'опубликован') : page.locale === 'kk' ? 'жоба' : 'черновик'} · /
        {page.locale === 'kk' ? 'kk/' : ''}
        {page.slug} · {page.locale === 'kk' ? 'кодтар іске қосылмайды' : 'коды страницы не запускаются'}
      </p>
      <LandingBlocks blocks={page.blocks} slug={page.slug} scripts={[]} />
    </>
  );
}
