'use server';

import { redirect } from 'next/navigation';
import { safeAdminRedirect } from '@/lib/auth/redirect';
import { authenticate } from '@/lib/auth/service';
import { getClientIp, getUserAgent, setSessionCookie } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { getAuthSecret } from '@/lib/env';
import { log } from '@/lib/log';
import type { MessageKey } from '@/lib/admin-i18n';
import { setAdminLocaleCookie } from '@/lib/admin-i18n/server';
import { isAdminLocale } from '@/lib/admin-i18n/config';

export interface LoginState {
  error?: string;
  errorKey?: MessageKey;
  vars?: Record<string, number>;
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  let result;
  try {
    result = await authenticate(prisma, {
      secret: getAuthSecret(),
      email: formData.get('email'),
      password: formData.get('password'),
      clientIp: await getClientIp(),
      userAgent: await getUserAgent(),
    });
  } catch {
    log.error('auth.login.server_error');
    return { error: 'Сервис временно недоступен. Попробуйте позже.', errorKey: 'auth.err.unavailable' };
  }

  if (!result.ok) {
    if (result.error === 'RATE_LIMITED') {
      const minutes = Math.max(1, Math.ceil((result.retryAfterSeconds ?? 60) / 60));
      return { error: `Слишком много попыток входа. Повторите через ${minutes} мин.`, errorKey: 'auth.err.rateLimited', vars: { n: minutes } };
    }
    return { error: 'Неверный email или пароль', errorKey: 'auth.err.invalid' };
  }

  await setSessionCookie(result.token);
  // The profile language follows the user to this browser (login page next time).
  const saved = await prisma.user.findUnique({ where: { id: result.user.id }, select: { uiLocale: true } }).catch(() => null);
  if (isAdminLocale(saved?.uiLocale)) await setAdminLocaleCookie(saved.uiLocale);
  redirect(safeAdminRedirect(formData.get('next')));
}
