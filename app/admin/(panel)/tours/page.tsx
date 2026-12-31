import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, EmptyState, Field, PageHeader, Pagination, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import { TOUR_STATUS_LABELS, TOUR_STATUS_STYLES, TOUR_TRANSITIONS } from '@/lib/admin/labels';
import { listTours, tourFiltersSchema } from '@/lib/admin/tours';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatKzPhone } from '@/lib/phone';
import { formatTourNumber } from '@/lib/public/schemas';
import { tourStatusAction } from './actions';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('tr.tury') };
}

export default async function ToursPage(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const searchParams = await props.searchParams;
  const user = await requirePermission('tours:view');
  const { t, f: fmt } = await getAdminI18n();
  const canManage = hasPermission(user.role, 'tours:manage');
  const canSeeClients = hasPermission(user.role, 'clients:view');
  const filters = tourFiltersSchema.parse(searchParams);
  const { items, total, pages } = await listTours(prisma, filters);

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader title={t('tr.besplatnyeTury')} description={t('tr.zayavkiNaEkskursiyu')} />

      <form method="get" role="search" className={`${cardClass} grid grid-cols-2 md:grid-cols-5 gap-3 items-end`}>
        <div className="col-span-2">
          <Field id="q" label={t('tr.poiskImyaTelefon')}>
            <input id="q" name="q" defaultValue={filters.q} maxLength={100} className={inputClass} placeholder={t('tr.t00003Aygerim')} />
          </Field>
        </div>
        <Field id="status" label={t('tr.status')}>
          <select id="status" name="status" defaultValue={filters.status ?? ''} className={inputClass}>
            <option value="">{t('tr.vse')}</option>
            {Object.keys(TOUR_STATUS_LABELS).map((k) => (
              <option key={k} value={k}>
                {labelOf(t, 'tourStatus', k)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="from" label={t('tr.s')}>
          <input id="from" name="from" type="date" defaultValue={filters.from} className={inputClass} />
        </Field>
        <Field id="to" label={t('tr.po')}>
          <input id="to" name="to" type="date" defaultValue={filters.to} className={inputClass} />
        </Field>
        <div className="flex gap-2 col-span-2 md:col-span-5">
          <button type="submit" className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand">
            {t('tr.nayti')}
          </button>
          <Link href="/admin/tours" className={linkButtonClass}>
            {t('tr.sbros')}
          </Link>
        </div>
      </form>

      <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
        {items.length === 0 ? (
          <EmptyState>{t('tr.zayavokNaTur')}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{t('tr.zayavkiNaTur')}</caption>
            <thead className="text-left text-text-secondary border-b border-border-light">
              <tr>
                <th scope="col" className="px-4 py-3">№</th>
                <th scope="col" className="px-4 py-3">{t('tr.kogda')}</th>
                <th scope="col" className="px-4 py-3">{t('tr.klient')}</th>
                <th scope="col" className="px-4 py-3">{t('tr.format')}</th>
                <th scope="col" className="px-4 py-3">{t('tr.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={`/admin/tours/${item.id}`} className="font-semibold text-brand-ink hover:underline">
                      {formatTourNumber(item.requestNumber)}
                    </Link>
                    <br />
                    <span className="text-xs text-text-secondary">{t('tr.created', { d: fmt.dateTime(item.createdAt) })}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {fmt.date(item.scheduledAt)}
                    <br />
                    <span className="text-text-secondary">
                      {fmt.time(item.scheduledAt)}–{fmt.time(item.scheduledEnd)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {canSeeClients ? (
                      <Link href={`/admin/clients/${item.client.id}`} className="hover:underline">
                        {item.client.name}
                      </Link>
                    ) : (
                      item.client.name
                    )}
                    <br />
                    <span className="text-text-secondary whitespace-nowrap">{formatKzPhone(item.client.normalizedPhone)}</span>
                  </td>
                  <td className="px-4 py-3">{item.format ? labelOf(t, 'tourFormat', item.format) ?? item.format : '—'}</td>
                  <td className="px-4 py-3 min-w-[12rem]">
                    <Badge className={TOUR_STATUS_STYLES[item.status]}>{labelOf(t, 'tourStatus', item.status)}</Badge>
                    {canManage && TOUR_TRANSITIONS[item.status].length > 0 && (
                      <ActionForm action={tourStatusAction} className="mt-2 flex gap-2 items-center">
                        <input type="hidden" name="tourId" value={item.id} />
                        <label htmlFor={`ts-${item.id}`} className="sr-only">
                          {t('tr.novyyStatus')}
                        </label>
                        <select id={`ts-${item.id}`} name="status" className={`${inputClass} py-1`}>
                          {TOUR_TRANSITIONS[item.status].map((s) => (
                            <option key={s} value={s}>
                              {labelOf(t, 'tourStatus', s)}
                            </option>
                          ))}
                        </select>
                        <SubmitButton variant="secondary" pendingLabel="…">
                          OK
                        </SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination basePath="/admin/tours" params={searchParams} page={filters.page} pages={pages} total={total} />
    </div>
  );
}
