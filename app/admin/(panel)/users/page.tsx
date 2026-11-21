import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { ROLES, type Role } from '@/lib/auth/permissions';
import type { Translate } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { createUserAction, inviteUserAction, resetPasswordAction, updateUserAction } from './actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.users') };
}

const inputClass =
  'w-full px-3 py-2 border border-border-light rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-strong';

function RoleSelect({ id, defaultValue, disabled, t }: { id: string; defaultValue: string; disabled?: boolean; t: Translate }) {
  return (
    <select id={id} name="role" defaultValue={defaultValue} disabled={disabled} className={inputClass}>
      {ROLES.map((role) => (
        <option key={role} value={role}>
          {t(`role.${role as Role}`)}
        </option>
      ))}
    </select>
  );
}

export default async function UsersPage() {
  const actor = await requirePermission('users:manage');
  const { t, f } = await getAdminI18n();
  const users = await prisma.user.findMany({
    orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
    select: { id: true, name: true, email: true, role: true, active: true, lastLoginAt: true },
  });

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">{t('nav.users')}</h1>
        <p className="text-text-secondary mt-1">{t('us.desc')}</p>
      </div>

      <section aria-labelledby="staff-list" className="space-y-3">
        <h2 id="staff-list" className="text-lg font-bold">
          {t('us.list')}
        </h2>
        {users.map((user) => {
          const isSelf = user.id === actor.id;
          return (
            <article key={user.id} className="bg-white border border-border-light rounded-card p-5">
              <div className="flex flex-wrap justify-between gap-2 mb-4">
                <div>
                  <p className="font-semibold">
                    {user.name} {isSelf && <span className="text-text-secondary font-normal">{t('us.you')}</span>}
                  </p>
                  <p className="text-sm text-text-secondary break-all">{user.email}</p>
                </div>
                <p className="text-sm text-text-secondary">{t('us.lastLogin', { d: f.dateTime(user.lastLoginAt) })}</p>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <ActionForm action={updateUserAction} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <div className="flex-1 min-w-[10rem]">
                    <label htmlFor={`role-${user.id}`} className="block text-xs font-semibold mb-1">
                      {t('us.role')}
                    </label>
                    <RoleSelect id={`role-${user.id}`} defaultValue={user.role} disabled={isSelf} t={t} />
                  </div>
                  <label className="flex items-center gap-2 text-sm py-2">
                    <input type="checkbox" name="active" defaultChecked={user.active} disabled={isSelf} className="w-4 h-4" />
                    {t('us.active')}
                  </label>
                  {!isSelf && <SubmitButton variant="secondary">{t('common.save')}</SubmitButton>}
                </ActionForm>
                <ActionForm action={resetPasswordAction} resetOnSuccess className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <div className="flex-1 min-w-[10rem]">
                    <label htmlFor={`pw-${user.id}`} className="block text-xs font-semibold mb-1">
                      {t('us.newPassword')}
                    </label>
                    <input
                      id={`pw-${user.id}`}
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={PASSWORD_MIN_LENGTH}
                      required
                      className={inputClass}
                    />
                  </div>
                  <SubmitButton variant="secondary">{t('us.changePassword')}</SubmitButton>
                </ActionForm>
              </div>
            </article>
          );
        })}
      </section>

      <section aria-labelledby="invite-user" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="invite-user" className="text-lg font-bold mb-1">
          {t('us.inviteTitle')}
        </h2>
        <p className="text-sm text-text-secondary mb-4">
          {t('us.inviteDesc', { role: t('role.ANALYST') })}
        </p>
        <ActionForm action={inviteUserAction} resetOnSuccess className="grid md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="inv-name" className="block text-xs font-semibold mb-1">
              {t('common.name')}
            </label>
            <input id="inv-name" name="name" required maxLength={100} className={inputClass} />
          </div>
          <div>
            <label htmlFor="inv-email" className="block text-xs font-semibold mb-1">
              Email
            </label>
            <input id="inv-email" name="email" type="email" required maxLength={254} autoComplete="off" className={inputClass} />
          </div>
          <div>
            <label htmlFor="inv-role" className="block text-xs font-semibold mb-1">
              {t('us.role')}
            </label>
            <RoleSelect id="inv-role" defaultValue="ANALYST" t={t} />
          </div>
          <div className="md:col-span-3">
            <SubmitButton>{t('us.invite')}</SubmitButton>
          </div>
        </ActionForm>
      </section>

      <section aria-labelledby="new-user" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="new-user" className="text-lg font-bold mb-4">
          {t('us.addTitle')}
        </h2>
        <ActionForm action={createUserAction} resetOnSuccess className="grid md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="new-name" className="block text-xs font-semibold mb-1">
              {t('common.name')}
            </label>
            <input id="new-name" name="name" required maxLength={100} className={inputClass} />
          </div>
          <div>
            <label htmlFor="new-email" className="block text-xs font-semibold mb-1">
              Email
            </label>
            <input id="new-email" name="email" type="email" required maxLength={254} autoComplete="off" className={inputClass} />
          </div>
          <div>
            <label htmlFor="new-role" className="block text-xs font-semibold mb-1">
              {t('us.role')}
            </label>
            <RoleSelect id="new-role" defaultValue="OPERATOR" t={t} />
          </div>
          <div>
            <label htmlFor="new-password" className="block text-xs font-semibold mb-1">
              {t('us.initialPassword', { n: PASSWORD_MIN_LENGTH })}
            </label>
            <input
              id="new-password"
              name="password"
              type="password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete="new-password"
              className={inputClass}
            />
          </div>
          <div className="md:col-span-2">
            <SubmitButton>{t('common.add')}</SubmitButton>
          </div>
        </ActionForm>
      </section>
    </div>
  );
}
