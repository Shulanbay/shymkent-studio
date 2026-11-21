import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { LanguageSwitcher } from '@/components/admin/i18n/LanguageSwitcher';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { requireUser } from '@/lib/auth/session';
import { changeOwnPasswordAction } from './actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.account') };
}

const inputClass =
  'w-full px-3 py-2 border border-border-light rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-strong';

export default async function AccountPage() {
  const user = await requireUser();
  const { t } = await getAdminI18n();
  return (
    <div className="space-y-8 max-w-xl">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">{t('nav.account')}</h1>
        <p className="text-text-secondary mt-1 break-all">
          {user.name} · {user.email} · {t(`role.${user.role}`)}
        </p>
      </div>
      <section aria-labelledby="lang-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="lang-heading" className="text-lg font-bold mb-1">
          {t('acc.language')}
        </h2>
        <p className="text-sm text-text-secondary mb-3">{t('acc.languageHint')}</p>
        <div className="inline-block rounded-xl bg-bg-light">
          <LanguageSwitcher tone="light" />
        </div>
      </section>
      <section aria-labelledby="pw-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="pw-heading" className="text-lg font-bold mb-4">
          {t('acc.changePassword')}
        </h2>
        <ActionForm action={changeOwnPasswordAction} resetOnSuccess className="space-y-4">
          <div>
            <label htmlFor="currentPassword" className="block text-xs font-semibold mb-1">
              {t('acc.current')}
            </label>
            <input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required className={inputClass} />
          </div>
          <div>
            <label htmlFor="newPassword" className="block text-xs font-semibold mb-1">
              {t('acc.new', { n: PASSWORD_MIN_LENGTH })}
            </label>
            <input id="newPassword" name="newPassword" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required className={inputClass} />
          </div>
          <div>
            <label htmlFor="confirmPassword" className="block text-xs font-semibold mb-1">
              {t('acc.repeat')}
            </label>
            <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required className={inputClass} />
          </div>
          <SubmitButton>{t('acc.changePassword')}</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
