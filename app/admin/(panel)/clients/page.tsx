import Link from 'next/link';
import { EmptyState, Field, PageHeader, Pagination, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import { clientFiltersSchema, listClients } from '@/lib/admin/clients';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatKzPhone } from '@/lib/phone';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('cl.klienty') };
}

export default async function ClientsPage(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, f: fmt } = await getAdminI18n();
  const searchParams = await props.searchParams;
  await requirePermission('clients:view');
  const filters = clientFiltersSchema.parse(searchParams);
  const { items, total, pages } = await listClients(prisma, filters);

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader title={t('cl.klienty')} description={t('cl.odinKlientNa')} />
      <form method="get" role="search" className={`${cardClass} flex flex-wrap items-end gap-3`}>
        <div className="flex-1 min-w-[14rem]">
          <Field id="q" label={t('cl.poiskImyaTelefon')}>
            <input id="q" name="q" defaultValue={filters.q} maxLength={100} className={inputClass} />
          </Field>
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand">
          {t('cl.nayti')}
        </button>
        <Link href="/admin/clients" className={linkButtonClass}>
          {t('cl.sbros')}
        </Link>
      </form>

      <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
        {items.length === 0 ? (
          <EmptyState>{t('cl.klientovNeNaydeno')}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{t('cl.klienty')}</caption>
            <thead className="text-left text-text-secondary border-b border-border-light">
              <tr>
                <th scope="col" className="px-4 py-3">{t('cl.klient')}</th>
                <th scope="col" className="px-4 py-3">{t('cl.telefon')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('cl.zakazov')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('cl.turov')}</th>
                <th scope="col" className="px-4 py-3 text-right">{t('cl.summaZakazov')}</th>
                <th scope="col" className="px-4 py-3">{t('cl.sNamiS')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {items.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/clients/${c.id}`} className="font-semibold text-brand-ink hover:underline">
                      {c.name}
                    </Link>
                    {c.company && <span className="block text-text-secondary">{c.company}</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatKzPhone(c.normalizedPhone)}</td>
                  <td className="px-4 py-3 text-right">{c._count.bookings}</td>
                  <td className="px-4 py-3 text-right">{c._count.tourRequests}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{fmt.money(c.totalAmount)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{fmt.date(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination basePath="/admin/clients" params={searchParams} page={filters.page} pages={pages} total={total} />
    </div>
  );
}
