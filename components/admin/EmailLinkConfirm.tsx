'use client';

import { consumeEmailLinkAction, type ConsumeState } from '@/app/admin/login/email-actions';
import { useAdminI18n } from './i18n/AdminI18nProvider';
import { useKeepAction } from './useKeepAction';

export function EmailLinkConfirm({ token, next }: { token: string; next?: string }) {
  const { state, pending, formProps } = useKeepAction<ConsumeState>(consumeEmailLinkAction, {});
  const { t, serverText } = useAdminI18n();
  return (
    <form {...formProps} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {next && <input type="hidden" name="next" value={next} />}
      {state.error ? (
        <>
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-card px-4 py-3">
            {serverText(state.error, state.errorKey)}
          </p>
          <a href="/admin/login" className="btn-secondary w-full">
            {t('auth.requestNew')}
          </a>
        </>
      ) : (
        <button type="submit" className="btn-primary w-full disabled:opacity-60" disabled={pending} aria-disabled={pending}>
          {pending ? t('auth.entering') : t('auth.enterCrm')}
        </button>
      )}
    </form>
  );
}
