// Client reviews shown on the home page. Pure data module.
//
// RULE: only real reviews approved for publication go here. Never invent
// names, quotes, ratings or companies. While the list is empty, the site shows
// no reviews section at all (the free-tour block serves as the honest
// "see it yourself" alternative), and no rating is added to structured data.
//
// To publish a review, the owner provides: the public name (or signature the
// client agreed to), the text in the language it was written in, the source,
// a link to it when it is public (2GIS, Google, Instagram), and the client's
// consent.

export interface Review {
  /** Public name or signature the client agreed to. */
  author: string;
  /** Optional role / company, only with the client's permission. */
  role?: string;
  /** The review as written (not translated, not edited beyond typos). */
  text: string;
  /** Language of the text. */
  lang: 'ru' | 'kk';
  /** Where it was published: "2ГИС", "Google", "Instagram", "лично". */
  source: string;
  /** Public link to the original, when there is one (https only). */
  sourceUrl?: string;
  /** Must be true: the client allowed publication on the site. */
  consent: true;
  /** Optional photo under /public (only with permission). */
  photo?: string;
}

export const REVIEWS: Review[] = [];

/** Reviews that may be shown: with consent, non-empty text, safe link. */
export function publishedReviews(reviews: Review[] = REVIEWS): Review[] {
  return reviews.filter((r) => r.consent === true && r.author.trim() && r.text.trim() && r.source.trim() && (!r.sourceUrl || r.sourceUrl.startsWith('https://')));
}
