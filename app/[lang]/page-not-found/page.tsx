import type { Metadata } from 'next';
import { NotFoundContent } from '@/components/site/NotFoundContent';
import { localeOf } from '@/lib/i18n';
import { NOT_FOUND_TITLE, SITE_NAME } from '@/lib/page-titles';

// Target of the middleware for unknown addresses (served with status 404), so
// the "page not found" page is rendered on the server in the visitor's language.
export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: `${NOT_FOUND_TITLE[await localeOf(props.params)]} | ${SITE_NAME}`, robots: { index: false, follow: true } };
}

export default function PageNotFound() {
  return <NotFoundContent />;
}
