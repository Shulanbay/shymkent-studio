import { TourForm } from '@/components/tour/TourForm';
import { TourIntro } from '@/components/tour/TourIntro';
import type { Metadata } from 'next';
import { localeOf } from '@/lib/i18n';
import { pageMetadata } from '@/lib/seo';

export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return pageMetadata('/studio-tour', await localeOf(props.params));
}

export default function StudioTourPage() {
  return (
    <div className="min-h-screen bg-bg-light">
      <div className="container-max py-12 md:py-24">
        <div className="max-w-2xl mx-auto">
          <TourIntro />
          <TourForm />
        </div>
      </div>
    </div>
  );
}
