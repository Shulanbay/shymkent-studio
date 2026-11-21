import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth/session';
import { ADMIN_LOCALE_COOKIE, DEFAULT_ADMIN_LOCALE, isAdminLocale, type AdminLocale } from './config';
import { createFormat, createT, type Formatters, type Translate } from './index';

/**
 * Language of the current CRM request: the signed-in user's profile choice;
 * before sign-in the browser cookie; otherwise Russian (also for analysts).
 */
export const getAdminLocale = cache(async (): Promise<AdminLocale> => {
  const user = await getCurrentUser();
  if (user) {
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { uiLocale: true } }).catch(() => null);
    return isAdminLocale(row?.uiLocale) ? row.uiLocale : DEFAULT_ADMIN_LOCALE;
  }
  const cookie = (await cookies()).get(ADMIN_LOCALE_COOKIE)?.value;
  return isAdminLocale(cookie) ? cookie : DEFAULT_ADMIN_LOCALE;
});

export async function getAdminI18n(): Promise<{ locale: AdminLocale; t: Translate; f: Formatters }> {
  const locale = await getAdminLocale();
  return { locale, t: createT(locale), f: createFormat(locale) };
}

export async function setAdminLocaleCookie(locale: AdminLocale) {
  (await cookies()).set(ADMIN_LOCALE_COOKIE, locale, { path: '/', sameSite: 'lax', httpOnly: true, maxAge: 365 * 86400, secure: process.env.NODE_ENV === 'production' && (process.env.AUTH_URL ?? '').startsWith('https://') });
}
