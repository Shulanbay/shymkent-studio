import { ZodError } from 'zod';
import { decodeMessage, keyForRussian, translate, type MessageKey, type Vars } from '@/lib/admin-i18n';
import { AuthorizationError } from '@/lib/auth/session';
import { RuleError } from './errors';
import { log } from '@/lib/log';

/**
 * Result of a CRM Server Action. `error` / `message` are Russian texts (kept
 * for logs and tests); `errorKey` / `messageKey` + `vars` let the form show
 * them in the user's language (components/admin/ActionForm.tsx).
 */
export interface ActionState {
  ok?: boolean;
  message?: string;
  error?: string;
  messageKey?: MessageKey;
  errorKey?: MessageKey;
  vars?: Vars;
}

export function okState(messageKey: MessageKey, vars?: Vars): ActionState {
  return { ok: true, messageKey, vars };
}
export function errorState(errorKey: MessageKey, vars?: Vars): ActionState {
  return { errorKey, vars };
}

/** Converts an unexpected error in a Server Action into a safe message (no internals leak to the client). */
export function actionError(error: unknown): ActionState {
  if (error instanceof AuthorizationError) return { error: error.message, errorKey: error.status === 401 ? 'errors.unauthorized' : 'errors.forbidden' };
  if (error instanceof RuleError) {
    const key = (error.key as MessageKey | undefined) ?? keyForRussian(error.message);
    return { error: error.message, ...(key ? { errorKey: key, vars: error.vars } : {}) };
  }
  if (error instanceof ZodError) {
    const text = error.issues[0]?.message;
    const decoded = text ? decodeMessage(text) : null;
    if (decoded) return { error: translate('ru', decoded.key, decoded.vars), errorKey: decoded.key, vars: decoded.vars };
    const key = text ? keyForRussian(text) : 'errors.checkInput';
    return { error: text ?? 'Проверьте введённые данные', ...(key ? { errorKey: key } : {}) };
  }
  log.error('admin.action_failed', { error });
  return { error: 'Не удалось сохранить изменения. Попробуйте ещё раз.', errorKey: 'errors.saveFailed' };
}
