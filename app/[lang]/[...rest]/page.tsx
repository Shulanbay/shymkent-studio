import { notFound } from 'next/navigation';

// Any unknown address under a language renders the site's 404 page with a 404 status.
export default function UnknownPage() {
  notFound();
}
