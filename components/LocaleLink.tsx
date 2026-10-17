'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { useLanguage } from './LanguageContext';

/** next/link that keeps the visitor in the current language ("/pricing" → "/kk/pricing" on the Kazakh site). */
export function LocaleLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const { href: localize } = useLanguage();
  return <Link href={localize(href)} {...props} />;
}
