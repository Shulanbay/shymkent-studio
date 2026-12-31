import Link from 'next/link';
import { Badge, EmptyState, Field, PageHeader, Pagination, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import {
  PAYMENT_KIND_LABELS,
  } from '@/lib/admin/labels';
import { ALL_PAYMENT_METHODS, listDebts, listPayments, paymentFiltersSchema } from '@/lib/admin/payments';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatKzPhone } from '@/lib/phone';
import { formatBookingNumber } from '@/lib/public/schemas';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.payments') };
}

export default async function PaymentsPage(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t } = await getAdminI18n();
  const searchParams = await props.searchParams;
  await requirePermission('payments:manage');
  const f = paymentFiltersSchema.parse(searchParams);
  const tabs = [
    ['payments', t('pay.operatsii')],
    ['debts', t('pay.zadolzhennosti')],
  ] as const;

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title={t('nav.payments')}
        description={t('pay.zhurnalOperatsiyProvedennye')}
        actions={
          <nav aria-label={t('pay.razdel')} className="flex gap-1 bg-white border border-border-light rounded-xl p-1">
            {tabs.map(([v, label]) => (
              <Link
                key={v}
                href={`/admin/payments?view=${v}`}
                aria-current={f.view === v ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-lg text-sm ${f.view === v ? 'bg-brand-gradient text-on-brand font-semibold' : 'hover:bg-bg-light'}`}
              >
                {label}
              </Link>
            ))}
          </nav>
        }
      />
      <form method="get" role="search" className={`${cardClass} grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 items-end`}>
        <input type="hidden" name="view" value={f.view} />
        <div className="col-span-2">
          <Field id="q" label={t('pay.zakazKlientTelefon')}>
            <input id="q" name="q" defaultValue={f.q} maxLength={100} className={inputClass} />
          </Field>
        </div>
        {f.view === 'payments' && (
          <>
            <Field id="kind" label={t('pay.tip')}>
              <select id="kind" name="kind" defaultValue={f.kind ?? ''} className={inputClass}>
                <option value="">{t('pay.vse')}</option>
                {Object.keys(PAYMENT_KIND_LABELS).map((k) => (
                  <option key={k} value={k}>
                    {labelOf(t, 'paymentKind', k)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="status" label={t('pay.status')}>
              <select id="status" name="status" defaultValue={f.status ?? ''} className={inputClass}>
                <option value="">{t('pay.vse')}</option>
                <option value="PAID">{t('pay.proveden')}</option>
                <option value="PENDING">{t('pay.ozhidaet')}</option>
                <option value="FAILED">{t('pay.neProshel')}</option>
              </select>
            </Field>
            <Field id="method" label={t('pay.sposob')}>
              <select id="method" name="method" defaultValue={f.method ?? ''} className={inputClass}>
                <option value="">{t('pay.vse')}</option>
                {ALL_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {labelOf(t, 'paymentMethod', m)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="from" label={t('pay.s')}>
              <input id="from" name="from" type="date" defaultValue={f.from} className={inputClass} />
            </Field>
            <Field id="to" label={t('pay.po')}>
              <input id="to" name="to" type="date" defaultValue={f.to} className={inputClass} />
            </Field>
          </>
        )}
        <div className="flex gap-2">
          <button type="submit" className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand">
            {t('pay.nayti')}
          </button>
          <Link href={`/admin/payments?view=${f.view}`} className={linkButtonClass}>
            {t('pay.sbros')}
          </Link>
        </div>
      </form>

      {f.view === 'payments' ? <PaymentsTable f={f} params={searchParams} /> : <DebtsTable f={f} params={searchParams} />}
    </div>
  );
}

async function PaymentsTable({ f, params }: { f: ReturnType<typeof paymentFiltersSchema.parse>; params: Record<string, string | undefined> }) {
  const { t, f: fmt } = await getAdminI18n();
  const { items, total, pages, netSettled } = await listPayments(prisma, f);
  return (
    <>
      <p className="text-sm">
        {t('pay.netSettled')} <strong>{fmt.money(netSettled)}</strong>
      </p>
      <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
        {items.length === 0 ? (
          <EmptyState>{t('pay.operatsiyNet')}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{t('pay.operatsii')}</caption>
            <thead className="text-left text-text-secondary border-b border-border-light">
              <tr>
                <th scope="col" className="px-4 py-3">{t('pay.data')}</th>
                <th scope="col" className="px-4 py-3">{t('pay.zakaz')}</th>
                <th scope="col" className="px-4 py-3">{t('pay.operatsiya')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('pay.summa')}</th>
                <th scope="col" className="px-4 py-3">{t('pay.ktoProvel')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {items.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 whitespace-nowrap">{fmt.dateTime(p.paidAt ?? p.createdAt)}</td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/bookings/${p.booking.id}`} className="text-brand-ink hover:underline font-semibold">
                      {formatBookingNumber(p.booking.bookingNumber)}
                    </Link>
                    <span className="block text-xs text-text-secondary">{p.booking.client.name}</span>
                  </td>
                  <td className="px-4 py-3">
                    {labelOf(t, 'paymentKind', p.kind)} · {labelOf(t, 'paymentMethod', p.method)}{' '}
                    <Badge className={p.status === 'PAID' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}>{labelOf(t, 'entryStatus', p.status)}</Badge>
                    {p.reference && <span className="block text-xs text-text-secondary">№{p.reference}</span>}
                  </td>
                  <td className={`px-4 py-3 text-right whitespace-nowrap font-semibold ${p.signedAmount < 0 ? 'text-red-700' : 'text-green-700'}`}>
                    {p.signedAmount < 0 ? '−' : '+'}
                    {fmt.money(p.amount)}
                  </td>
                  <td className="px-4 py-3">{p.recordedBy?.name ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination basePath="/admin/payments" params={params} page={f.page} pages={pages} total={total} />
    </>
  );
}

async function DebtsTable({ f, params }: { f: ReturnType<typeof paymentFiltersSchema.parse>; params: Record<string, string | undefined> }) {
  const { t, f: fmt } = await getAdminI18n();
  const { items, total, pages, outstanding } = await listDebts(prisma, f);
  return (
    <>
      <p className="text-sm">
        {t('pay.outstanding')} <strong className="text-red-700">{fmt.money(outstanding)}</strong>
      </p>
      <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
        {items.length === 0 ? (
          <EmptyState>{t('pay.zadolzhennosteyNet')}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{t('pay.zadolzhennosti')}</caption>
            <thead className="text-left text-text-secondary border-b border-border-light">
              <tr>
                <th scope="col" className="px-4 py-3">{t('pay.zakaz')}</th>
                <th scope="col" className="px-4 py-3">{t('pay.semka')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('pay.stoimost')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('pay.oplacheno')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('pay.ostatok')}</th>
                <th scope="col" className="px-4 py-3">{t('pay.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {items.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/bookings/${b.id}`} className="text-brand-ink hover:underline font-semibold">
                      {formatBookingNumber(b.bookingNumber)}
                    </Link>
                    <span className="block text-xs text-text-secondary">
                      {b.client.name} · {formatKzPhone(b.client.normalizedPhone)}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{fmt.date(b.startAt)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{fmt.money(b.totalAmount)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{fmt.money(b.paidAmount)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap font-semibold text-red-700">{fmt.money(b.totalAmount - b.paidAmount)}</td>
                  <td className="px-4 py-3">
                    {labelOf(t, 'bookingStatus', b.status)}
                    <span className="block text-xs text-text-secondary">{labelOf(t, 'paymentStatus', b.paymentStatus)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination basePath="/admin/payments" params={params} page={f.page} pages={pages} total={total} />
    </>
  );
}
