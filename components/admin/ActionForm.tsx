'use client';

import { useEffect, useRef } from 'react';
import type { ActionState } from '@/lib/admin/action-state';
import { useAdminI18n } from './i18n/AdminI18nProvider';
import { FormPendingContext, useFormPending, useKeepAction } from './useKeepAction';

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function SubmitButton({
  children,
  variant = 'primary',
  pendingLabel,
  confirm,
  name,
  value,
}: {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  pendingLabel?: string;
  /** Asks for confirmation first (irreversible or destructive actions). */
  confirm?: string;
  name?: string;
  value?: string;
}) {
  const pending = useFormPending();
  const { t } = useAdminI18n();
  const styles = {
    primary: 'bg-brand-gradient text-on-brand hover:bg-brand-gradient-hover',
    secondary: 'border border-border-light bg-white hover:border-brand',
    danger: 'border border-red-200 bg-white text-red-700 hover:bg-red-50',
  }[variant];
  return (
    <button
      type="submit"
      name={name}
      value={value}
      onClick={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
      disabled={pending}
      aria-disabled={pending}
      className={`px-4 py-2 rounded-xl text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong disabled:opacity-60 ${styles}`}
    >
      {pending ? (pendingLabel ?? t('common.saving')) : children}
    </button>
  );
}

/**
 * Form bound to a Server Action; shows the action's success or error message.
 * Input is kept on errors. `resetOnSuccess` clears create-forms (new user, comment, payment) after a successful save.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const { state, pending, formProps } = useKeepAction<ActionState>(action, {});
  const { serverText } = useAdminI18n();
  const error = serverText(state.error, state.errorKey, state.vars);
  const message = state.ok ? serverText(state.message, state.messageKey, state.vars) : null;
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state.ok) formRef.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={formRef} {...formProps} className={className} aria-busy={pending}>
      <FormPendingContext.Provider value={pending}>
        {children}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="mt-3 text-sm text-green-700">
            {message}
          </p>
        )}
      </FormPendingContext.Provider>
    </form>
  );
}
