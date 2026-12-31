import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, EmptyState, Field, PageHeader, Pagination, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import { BOOKING_SORTS, bookingFiltersSchema, listBookings } from '@/lib/admin/bookings';
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_STYLES, BOOKING_TRANSITIONS, PAYMENT_STATUS_LABELS } from '@/lib/admin/labels';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatKzPhone } from '@/lib/phone';
import { formatBookingNumber } from '@/lib/public/schemas';
import { changeStatusAction } from './actions';
import { labelOf } from '@/lib/admin-i18n/labels';
import type { MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.bookings') };
}

const SORT_LABELS: Record<keyof typeof BOOKING_SORTS, MessageKey> = {
  created_desc: 'bk.snachalaNovyeZayavki',
  start_asc: 'bk.poDateSemki',
  start_desc: 'bk.poDateSemki2',
  amount_desc: 'bk.poSumme',
};

export default async function BookingsPage(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const searchParams = await props.searchParams;
  const user = await requirePermission('bookings:view');
  const { t, f: fmt, locale } = await getAdminI18n();
  const nameOf = (item: { nameRu: string; nameKk: string }) => locale === 'kk' ? item.nameKk : item.nameRu;
  const canManage = hasPermission(user.role, 'bookings:manage');
  const filters = bookingFiltersSchema.parse(searchParams);
  const [{ items, total, pages }, rooms, services] = await Promise.all([
    listBookings(prisma, filters),
    prisma.room.findMany({ orderBy: { sortOrder: 'asc' }, select: { slug: true, nameRu: true, nameKk: true } }),
    prisma.service.findMany({ orderBy: { sortOrder: 'asc' }, select: { slug: true, nameRu: true, nameKk: true } }),
  ]);

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader title={t('nav.bookings')} description={t('bk.zayavkiSSayta')} />

      <form method="get" className={`${cardClass} grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 items-end`} role="search">
        <div className="col-span-2">
          <Field id="attention" label={t('ops.attentionTitle')}>
          <select id="attention" name="attention" defaultValue={filters.attention ?? ''} className={inputClass}>
            <option value="">{t('common.all')}</option>
            <option value="email_missing">{t('ops.bookingEmailMissing')}</option>
            <option value="owner_missing">{t('ops.bookingOwnerMissing')}</option>
          </select>
        </Field>
        <Field id="q" label={t('bk.poiskImyaTelefon')}>
            <input id="q" name="q" defaultValue={filters.q} maxLength={100} className={inputClass} placeholder="SS-00012, +7 700…" />
          </Field>
        </div>
        <Field id="status" label={t('bk.status')}>
          <select id="status" name="status" defaultValue={filters.status ?? ''} className={inputClass}>
            <option value="">{t('bk.vse')}</option>
            {Object.keys(BOOKING_STATUS_LABELS).map((k) => (
              <option key={k} value={k}>
                {labelOf(t, 'bookingStatus', k)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="room" label={t('bk.komnata')}>
          <select id="room" name="room" defaultValue={filters.room ?? ''} className={inputClass}>
            <option value="">{t('bk.vse')}</option>
            {rooms.map((r) => (
              <option key={r.slug} value={r.slug}>
                {nameOf(r)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="service" label={t('bk.tarif')}>
          <select id="service" name="service" defaultValue={filters.service ?? ''} className={inputClass}>
            <option value="">{t('bk.vse')}</option>
            {services.map((s) => (
              <option key={s.slug} value={s.slug}>
                {nameOf(s)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="payment" label={t('bk.oplata')}>
          <select id="payment" name="payment" defaultValue={filters.payment ?? ''} className={inputClass}>
            <option value="">{t('bk.vse')}</option>
            {Object.keys(PAYMENT_STATUS_LABELS).map((k) => (
              <option key={k} value={k}>
                {labelOf(t, 'paymentStatus', k)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="from" label={t('bk.semkaS')}>
          <input id="from" name="from" type="date" defaultValue={filters.from} className={inputClass} />
        </Field>
        <Field id="to" label={t('bk.po')}>
          <input id="to" name="to" type="date" defaultValue={filters.to} className={inputClass} />
        </Field>
        <Field id="sort" label={t('bk.sortirovka')}>
          <select id="sort" name="sort" defaultValue={filters.sort} className={inputClass}>
            {Object.entries(SORT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex gap-2 col-span-2 md:col-span-1">
          <button type="submit" className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand hover:bg-brand-gradient-hover">
            {t('bk.nayti')}
          </button>
          <Link href="/admin/bookings" className={linkButtonClass}>
            {t('bk.sbros')}
          </Link>
        </div>
      </form>

      <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
        {items.length === 0 ? (
          <EmptyState>{t('bk.zakazovPoEtim')}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{t('bk.spisokZakazov')}</caption>
            <thead className="text-left text-text-secondary border-b border-border-light">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">№</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t('bk.semka')}</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t('bk.klient')}</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t('bk.komnataTarif')}</th>
                <th scope="col" className="px-4 py-3 font-semibold text-right">{t('bk.summa')}</th>
                <th scope="col" className="px-4 py-3 font-semibold">{t('bk.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {items.map((b) => (
                <tr key={b.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <Link href={`/admin/bookings/${b.id}`} className="font-semibold text-brand-ink hover:underline">
                      {formatBookingNumber(b.bookingNumber)}
                    </Link>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {fmt.date(b.startAt)}
                    <br />
                    <span className="text-text-secondary">
                      {fmt.time(b.startAt)}–{fmt.time(b.endAt)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/clients/${b.client.id}`} className="hover:underline">
                      {b.client.name}
                    </Link>
                    <br />
                    <span className="text-text-secondary whitespace-nowrap">{formatKzPhone(b.client.normalizedPhone)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: b.room.color }} aria-hidden="true" />
                      {nameOf(b.room)}
                    </span>
                    <br />
                    <span className="text-text-secondary">{nameOf(b.service)}</span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {fmt.money(b.totalAmount)}
                    <br />
                    <span className="text-text-secondary text-xs">{labelOf(t, 'paymentStatus', b.paymentStatus)}</span>
                  </td>
                  <td className="px-4 py-3 min-w-[12rem]">
                    <Badge className={BOOKING_STATUS_STYLES[b.status]}>{labelOf(t, 'bookingStatus', b.status)}</Badge>
                    {canManage && BOOKING_TRANSITIONS[b.status].length > 0 && (
                      <ActionForm action={changeStatusAction} className="mt-2 flex gap-2 items-center">
                        <input type="hidden" name="bookingId" value={b.id} />
                        <label htmlFor={`st-${b.id}`} className="sr-only">
                          {t('bk.newStatusFor', { n: formatBookingNumber(b.bookingNumber) })}
                        </label>
                        <select id={`st-${b.id}`} name="status" className={`${inputClass} py-1`} defaultValue={BOOKING_TRANSITIONS[b.status][0]}>
                          {BOOKING_TRANSITIONS[b.status].map((s) => (
                            <option key={s} value={s}>
                              {labelOf(t, 'bookingStatus', s)}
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
      <Pagination basePath="/admin/bookings" params={searchParams} page={filters.page} pages={pages} total={total} />
    </div>
  );
}
