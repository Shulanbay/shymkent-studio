import type { Metadata } from 'next';
import { HeroSection } from '@/components/sections/HeroSection';
import { RoomsSection } from '@/components/sections/RoomsSection';
import { PricingSection } from '@/components/sections/PricingSection';
import { AudienceSection } from '@/components/sections/AudienceSection';
import { BenefitsSection } from '@/components/sections/BenefitsSection';
import { FinalCtaSection } from '@/components/sections/FinalCtaSection';
import { ReviewsSection } from '@/components/sections/ReviewsSection';
import { ProcessSection } from '@/components/sections/ProcessSection';
import { ExamplesSection } from '@/components/sections/ExamplesSection';
import { TourSection } from '@/components/sections/TourSection';
import { FAQSection } from '@/components/sections/FAQSection';
import { getPublicCatalog } from '@/lib/public-catalog';
import { localeOf } from '@/lib/i18n';
import { pageMetadata } from '@/lib/seo';

const price = (value: number | undefined) => (value ?? 0).toLocaleString('ru-RU').replace(/ /g, ' ');

export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { services } = await getPublicCatalog();
  const of = (slug: string) => price(services.find((s) => s.slug === slug)?.basePrice);
  return pageMetadata('/', await localeOf(props.params), { values: { starter: of('starter'), pro: of('pro'), premium: of('premium') } });
}

export default function Home() {
  return (
    <div>
      <HeroSection />
      <AudienceSection />
      <RoomsSection />
      <PricingSection />
      <BenefitsSection />
      <ExamplesSection />
      <ProcessSection />
      <ReviewsSection />
      <TourSection />
      <FAQSection />
      <FinalCtaSection />
    </div>
  );
}
