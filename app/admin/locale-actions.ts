'use server';

import { isAdminLocale } from '@/lib/admin-i18n/config';
import { setAdminLocaleCookie } from '@/lib/admin-i18n/server';
import { getCurrentUser } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

/** Saves the CRM language in the profile (and on this browser). The page refreshes in place: URL, filters and period stay. */
export async function setAdminLocaleAction(locale: string): Promise<{ ok: boolean }> {
  if (!isAdminLocale(locale)) return { ok: false };
  await setAdminLocaleCookie(locale);
  const user = await getCurrentUser();
  if (user) await prisma.user.update({ where: { id: user.id }, data: { uiLocale: locale } });
  return { ok: true };
}
