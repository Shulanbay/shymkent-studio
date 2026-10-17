import { PrivacyContent } from '@/components/site/LegalContent';
import type { Metadata } from 'next';
import { localeOf } from '@/lib/i18n';
import { pageMetadata } from '@/lib/seo';

export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return pageMetadata('/privacy', await localeOf(props.params));
}

export default function PrivacyPage() {
  return <PrivacyContent />;
}
