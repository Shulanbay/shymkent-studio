'use client';

import { loginAction, type LoginState } from '@/app/admin/login/actions';
import { useAdminI18n } from './i18n/AdminI18nProvider';
import { useKeepAction } from './useKeepAction';

function SubmitButton({ pending }: { pending: boolean }) {
  const { t } = useAdminI18n();
  return (
    <button type="submit" className="btn-primary w-full disabled:opacity-60" disabled={pending} aria-disabled={pending}>
      {pending ? t('auth.signingIn') : t('auth.signIn')}
    </button>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const { state, pending, formProps } = useKeepAction<LoginState>(loginAction, {});
  const { t, serverText } = useAdminI18n();
  const error = serverText(state.error, state.errorKey, state.vars);

  return (
    <form {...formProps} className="space-y-5" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <div>
        <label htmlFor="email" className="block text-sm font-semibold mb-2">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          className="w-full px-4 py-3 border border-border-light rounded-card focus:outline-none focus:ring-2 focus:ring-brand-strong"
          aria-invalid={Boolean(state.error)}
          aria-describedby={state.error ? 'login-error' : undefined}
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-semibold mb-2">
          {t('auth.password')}
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={256}
          className="w-full px-4 py-3 border border-border-light rounded-card focus:outline-none focus:ring-2 focus:ring-brand-strong"
          aria-invalid={Boolean(state.error)}
          aria-describedby={state.error ? 'login-error' : undefined}
        />
      </div>
      {state.error && (
        <p id="login-error" role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-card px-4 py-3">
          {error}
        </p>
      )}
      <SubmitButton pending={pending} />
    </form>
  );
}
