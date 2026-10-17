import { Suspense } from 'react';
import { BookingForm } from '@/components/booking/BookingForm';
import { BookingTitle } from '@/components/booking/BookingTitle';
import type { Metadata } from 'next';
import { localeOf } from '@/lib/i18n';
import { pageMetadata } from '@/lib/seo';

export async function generateMetadata(props: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return pageMetadata('/book', await localeOf(props.params));
}

export default function BookingPage() {
  return (
    <div className="min-h-screen bg-bg-light">
      <div className="container-max py-12 md:py-24">
        <BookingTitle />
        {/* useSearchParams (?service=, ?room=) needs a Suspense boundary for static rendering. */}
        <Suspense fallback={<div className="bg-white rounded-card p-8 border border-border-light h-96" aria-busy="true" />}>
          <BookingForm />
        </Suspense>
      </div>
    </div>
  );
}
