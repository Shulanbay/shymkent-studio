import Link from 'next/link';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { cardClass, inputClass, PageHeader } from '@/components/admin/ui';
import { AD_PLATFORMS } from '@/lib/analytics/attribution';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { logAnalyticsView } from '@/lib/analytics/server/access-log';
import { requirePermission } from '@/lib/auth/session';
import { isMessageKey, type MessageKey } from '@/lib/admin-i18n';
import { prisma } from '@/lib/db';
import { createSpendAction, deleteSpendAction } from '../actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('an.spend') };
}
export const dynamic = 'force-dynamic';

export default async function SpendPage() {
  const user = await requirePermission('analytics:manage');
  await logAnalyticsView(prisma, user, 'spend');
  const { t, f } = await getAdminI18n();
  const platformName = (p: string) => (isMessageKey(`platform.${p}`) ? t(`platform.${p}` as MessageKey) : p);
  const rows = await prisma.adSpend.findMany({ orderBy: [{ dateFrom: 'desc' }, { createdAt: 'desc' }], take: 200 }).catch(() => null);

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title={t('an.spend')}
        description={t('sp.desc')}
        actions={
          <Link href="/admin/analytics" className="text-sm underline underline-offset-2">
            {t('dg.back')}
          </Link>
        }
      />
      <AnalyticsNav active="/admin/analytics/spend" />
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t('sp.warning')}</p>

      <section className={cardClass} aria-labelledby="new-spend">
        <h2 id="new-spend" className="mb-4 text-lg font-bold">
          {t('sp.add')}
        </h2>
        <ActionForm action={createSpendAction} resetOnSuccess className="grid gap-3 md:grid-cols-4">
          <div>
            <label htmlFor="s-platform" className="mb-1 block text-xs font-semibold">
              {t('an.t.platform')}
            </label>
            <select id="s-platform" name="platform" required className={inputClass}>
              {AD_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {platformName(p)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="s-campaign" className="mb-1 block text-xs font-semibold">
              {t('sp.campaign')}
            </label>
            <input id="s-campaign" name="campaign" maxLength={120} className={inputClass} />
          </div>
          <div>
            <label htmlFor="s-from" className="mb-1 block text-xs font-semibold">
              {t('common.from')}
            </label>
            <input id="s-from" name="dateFrom" type="date" required className={inputClass} />
          </div>
          <div>
            <label htmlFor="s-to" className="mb-1 block text-xs font-semibold">
              {t('common.to')}
            </label>
            <input id="s-to" name="dateTo" type="date" required className={inputClass} />
          </div>
          <div>
            <label htmlFor="s-amount" className="mb-1 block text-xs font-semibold">
              {t('sp.amount')}
            </label>
            <input id="s-amount" name="amount" type="number" min={0} step={1} required className={inputClass} />
          </div>
          <div>
            <label htmlFor="s-clicks" className="mb-1 block text-xs font-semibold">
              {t('sp.clicks')}
            </label>
            <input id="s-clicks" name="clicks" type="number" min={0} step={1} className={inputClass} />
          </div>
          <div>
            <label htmlFor="s-impr" className="mb-1 block text-xs font-semibold">
              {t('sp.impressions')}
            </label>
            <input id="s-impr" name="impressions" type="number" min={0} step={1} className={inputClass} />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="s-note" className="mb-1 block text-xs font-semibold">
              {t('sp.note')}
            </label>
            <input id="s-note" name="note" maxLength={300} className={inputClass} />
          </div>
          <div className="md:col-span-4">
            <SubmitButton>{t('common.add')}</SubmitButton>
          </div>
        </ActionForm>
      </section>

      <section className={`${cardClass} overflow-x-auto`} aria-labelledby="spend-list">
        <h2 id="spend-list" className="mb-3 text-lg font-bold">
          {t('sp.list')}
        </h2>
        {rows === null ? (
          <p className="text-sm text-text-secondary">{t('sp.unavailable')}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-text-secondary">{t('sp.empty')}</p>
        ) : (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border-light text-left text-xs text-text-secondary">
                {[t('an.t.platform'), t('an.t.campaign'), t('sp.period'), t('common.amount'), t('an.t.clicks'), t('sp.added'), ''].map((h) => (
                  <th key={h} scope="col" className="py-2 pr-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border-light last:border-0">
                  <td className="py-2 pr-3">{platformName(r.platform)}</td>
                  <td className="py-2 pr-3 break-words">{r.campaign ?? t('sp.wholePlatform')}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {f.day(r.dateFrom)} — {f.day(r.dateTo)}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{f.money(r.amount)}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.clicks ?? '—'}</td>
                  <td className="py-2 pr-3 text-xs text-text-secondary">{f.dateTime(r.createdAt)}</td>
                  <td className="py-2">
                    <ActionForm action={deleteSpendAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton variant="danger" confirm={t('sp.confirmDelete')}>
                        {t('common.delete')}
                      </SubmitButton>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
