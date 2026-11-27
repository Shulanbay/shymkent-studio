import type { Metadata } from 'next';
import { LandingBlocks } from '@/components/landing/LandingBlocks';
import { NotFoundContent } from '@/components/site/NotFoundContent';
import { localeOf } from '@/lib/i18n';
import { getPublishedLanding } from '@/lib/landing/store';
import { publicSiteUrl } from '@/lib/seo';

// Landing page built in the CRM. Reached through middleware.ts, which rewrites
// /<slug> (and /kk/<slug>) here only for published pages.
export const dynamicParams = true;
export const revalidate = 300;

export async function generateMetadata(props: { params: Promise<{ lang: string; slug: string }> }): Promise<Metadata> {
  const locale = await localeOf(props.params);
  const { slug } = await props.params;
  const page = await getPublishedLanding(slug, locale);
  if (!page) return { title: 'Not found', robots: { index: false, follow: false } };
  const url = `${publicSiteUrl()}${locale === 'kk' ? '/kk' : ''}/${page.slug}`;
  return {
    title: { absolute: page.title },
    description: page.metaDescription || undefined,
    alternates: { canonical: url },
    openGraph: { title: page.title, description: page.metaDescription || undefined, url, locale: locale === 'kk' ? 'kk_KZ' : 'ru_RU', type: 'website' },
    robots: page.indexable ? { index: true, follow: true } : { index: false, follow: true },
  };
}

export default async function LandingPage(props: { params: Promise<{ lang: string; slug: string }> }) {
  const locale = await localeOf(props.params);
  const { slug } = await props.params;
  const page = await getPublishedLanding(slug, locale);
  if (!page) return <NotFoundContent />;
  return <LandingBlocks blocks={page.blocks} slug={page.slug} scripts={page.scripts} />;
}
