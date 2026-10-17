import type { Metadata } from 'next';
import { PricingSection } from '@/components/sections/PricingSection';
import { PricingTerms } from '@/components/site/PricingTerms';
import { getPublicCatalog } from '@/lib/public-catalog';
import { localeOf } from '@/lib/i18n';
import { pageMetadata } from '@/lib/seo';

const price = (value: number | undefined) => (value ?? 0).toLocaleString('ru-RU').replace(/ /g, ' ');

export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { services } = await getPublicCatalog();
  const of = (slug: string) => price(services.find((s) => s.slug === slug)?.basePrice);
  return pageMetadata('/pricing', await localeOf(props.params), { values: { starter: of('starter'), pro: of('pro'), premium: of('premium') } });
}

export default function PricingPage() {
  return (
    <div className="min-h-screen">
      <PricingSection asPage />
      <PricingTerms />
    </div>
  );
}
