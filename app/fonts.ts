import { Onest } from 'next/font/google';

// Self-hosted at build time (no request to Google from the visitor's browser).
// cyrillic-ext carries the Kazakh letters (ә ғ қ ң ө ұ ү һ).
export const onest = Onest({
  subsets: ['latin', 'cyrillic', 'cyrillic-ext'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-onest',
});
