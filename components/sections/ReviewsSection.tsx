'use client';

import { useLanguage } from '@/components/LanguageContext';
import { publishedReviews } from '@/lib/reviews';

/**
 * Real, approved client reviews (lib/reviews.ts). Renders nothing while there
 * are none — the site never shows invented testimonials or ratings.
 */
export function ReviewsSection() {
  const { t } = useLanguage();
  const reviews = publishedReviews();
  if (reviews.length === 0) return null;
  return (
    <section data-analytics-section="reviews" className="bg-bg-light py-20 md:py-28" aria-labelledby="reviews-title">
      <div className="container-max">
        <h2 id="reviews-title" className="mb-12 text-center text-text-primary">
          {t('reviews.title')}
        </h2>
        <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {reviews.map((review) => (
            <li key={`${review.author}-${review.source}`} className="flex flex-col rounded-2xl border border-border-light bg-white p-6">
              <blockquote lang={review.lang} className="mb-5 flex-grow text-text-primary">
                {review.text}
              </blockquote>
              <p className="font-semibold text-text-primary">{review.author}</p>
              {review.role && <p className="text-sm text-text-secondary">{review.role}</p>}
              <p className="mt-2 text-sm text-text-secondary">
                {t('reviews.source')}:{' '}
                {review.sourceUrl ? (
                  <a href={review.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-brand-ink underline underline-offset-2">
                    {review.source}
                    <span className="sr-only"> {t('common.opensInNewTab')}</span>
                  </a>
                ) : (
                  review.source
                )}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
