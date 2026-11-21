import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { ActivityList } from '@/components/admin/ActivityList';
import { Badge, Field, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import { LEAD_SOURCES, LEAD_STATUSES } from '@/lib/admin/leads';
import { LEAD_STATUS_STYLES } from '@/lib/admin/labels';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatKzPhone } from '@/lib/phone';
import { formatBookingNumber, formatTourNumber } from '@/lib/public/schemas';
import { utcToZoned } from '@/lib/time';
import { moveLeadFormAction, updateLeadAction } from '../actions';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('ldd.lid') };
}

const toLocalInput = (d: Date | null) => {
  if (!d) return '';
  const z = utcToZoned(d);
  return `${z.date}T${z.time}`;
};

export default async function LeadPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requirePermission('leads:view');
  const { t, f: fmt } = await getAdminI18n();
  const canManage = hasPermission(user.role, 'leads:manage');
  const lead = await prisma.lead.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      assignedTo: { select: { name: true } },
      booking: { select: { id: true, bookingNumber: true, status: true } },
      tourRequest: { select: { id: true, requestNumber: true, status: true, scheduledAt: true } },
    },
  });
  if (!lead) notFound();
  const [staff, activity] = await Promise.all([
    prisma.user.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.activityLog.findMany({
      where: { entityType: 'Lead', entityId: lead.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { user: { select: { name: true } } },
    }),
  ]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <Link href="/admin/leads" className="text-sm text-text-secondary hover:underline">
          {t('ldd.vseLidy')}
        </Link>
        <h1 className="text-2xl md:text-3xl font-bold flex flex-wrap items-center gap-3 mt-1">
          {lead.client.name} <Badge className={LEAD_STATUS_STYLES[lead.status]}>{labelOf(t, 'leadStatus', lead.status)}</Badge>
        </h1>
        <p className="text-sm text-text-secondary">
          {t('ldd.createdAt', { d: fmt.dateTime(lead.createdAt) })} · {labelOf(t, 'leadSource', lead.source ?? 'other')}
          {lead.closedAt && ` · ${t('ldd.closedAt', { d: fmt.dateTime(lead.closedAt) })}`}
        </p>
        {lead.status === 'LOST' && lead.lostReason && <p className="text-sm mt-1">{t('ldd.lostReason', { v: lead.lostReason })}</p>}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {canManage && (
            <section className={cardClass} aria-labelledby="stage-h">
              <h2 id="stage-h" className="text-lg font-bold mb-3">
                {t('ldd.etap')}
              </h2>
              <ActionForm action={moveLeadFormAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="leadId" value={lead.id} />
                <Field id="status" label={t('ldd.novyyStatus')}>
                  <select id="status" name="status" defaultValue={lead.status} className={inputClass}>
                    {LEAD_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {labelOf(t, 'leadStatus', s)}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="flex-1 min-w-[12rem]">
                  <Field id="lostReason" label={t('ldd.prichinaOtkazaObyazatelno')}>
                    <input id="lostReason" name="lostReason" maxLength={500} className={inputClass} />
                  </Field>
                </div>
                <SubmitButton>{t('ldd.smenit')}</SubmitButton>
              </ActionForm>
            </section>
          )}

          <section className={cardClass} aria-labelledby="details-h">
            <h2 id="details-h" className="text-lg font-bold mb-3">
              {t('ldd.detali')}
            </h2>
            <ActionForm action={updateLeadAction} className="grid sm:grid-cols-2 gap-3">
              <input type="hidden" name="leadId" value={lead.id} />
              <Field id="title" label={t('ldd.tema')}>
                <input id="title" name="title" defaultValue={lead.title ?? ''} maxLength={120} disabled={!canManage} className={inputClass} />
              </Field>
              <Field id="source" label={t('ldd.istochnik')}>
                <select id="source" name="source" defaultValue={lead.source ?? 'other'} disabled={!canManage} className={inputClass}>
                  {LEAD_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {labelOf(t, 'leadSource', s)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="expectedAmount" label={t('ldd.ozhidaemayaSumma')}>
                <input id="expectedAmount" name="expectedAmount" type="number" min={0} step={1} defaultValue={lead.expectedAmount ?? ''} disabled={!canManage} className={inputClass} />
              </Field>
              <Field id="nextContactAt" label={t('ldd.sleduyuschiyKontaktVremya')}>
                <input id="nextContactAt" name="nextContactAt" type="datetime-local" defaultValue={toLocalInput(lead.nextContactAt)} disabled={!canManage} className={inputClass} />
              </Field>
              <Field id="assignedToId" label={t('ldd.otvetstvennyy')}>
                <select id="assignedToId" name="assignedToId" defaultValue={lead.assignedToId ?? ''} disabled={!canManage} className={inputClass}>
                  <option value="">{t('ldd.neNaznachen')}</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field id="notes" label={t('ldd.vnutrennieZametki')}>
                  <textarea id="notes" name="notes" rows={4} maxLength={5000} defaultValue={lead.notes ?? ''} disabled={!canManage} className={inputClass} />
                </Field>
              </div>
              {canManage && (
                <div>
                  <SubmitButton>{t('ldd.sohranit')}</SubmitButton>
                </div>
              )}
            </ActionForm>
          </section>

          <section className={cardClass} aria-labelledby="hist-h">
            <h2 id="hist-h" className="text-lg font-bold mb-3">
              {t('ldd.istoriya')}
            </h2>
            <ActivityList items={activity} />
          </section>
        </div>

        <div className="space-y-6">
          <section className={cardClass} aria-labelledby="client-h">
            <h2 id="client-h" className="text-lg font-bold mb-2">
              {t('ldd.klient')}
            </h2>
            <p className="font-semibold">{lead.client.name}</p>
            <p className="text-sm">{formatKzPhone(lead.client.normalizedPhone)}</p>
            {lead.client.email && <p className="text-sm break-all">{lead.client.email}</p>}
            <div className="flex flex-wrap gap-2 mt-3">
              <a href={`https://wa.me/${lead.client.normalizedPhone.replace('+', '')}`} target="_blank" rel="noopener noreferrer" className={linkButtonClass}>
                WhatsApp
              </a>
              {hasPermission(user.role, 'clients:view') && (
                <Link href={`/admin/clients/${lead.client.id}`} className={linkButtonClass}>
                  {t('ldd.kartochkaKlienta')}
                </Link>
              )}
            </div>
          </section>
          <section className={cardClass} aria-labelledby="links-h">
            <h2 id="links-h" className="text-lg font-bold mb-2">
              {t('ldd.svyazi')}
            </h2>
            <ul className="text-sm space-y-1">
              <li>
                {t('ldd.tourLink')}{' '}
                {lead.tourRequest ? (
                  <Link href={`/admin/tours/${lead.tourRequest.id}`} className="text-brand-ink hover:underline">
                    {formatTourNumber(lead.tourRequest.requestNumber)} · {fmt.dateTime(lead.tourRequest.scheduledAt)}
                  </Link>
                ) : (
                  '—'
                )}
              </li>
              <li>
                {t('ldd.bookingLink')}{' '}
                {lead.booking ? (
                  <Link href={`/admin/bookings/${lead.booking.id}`} className="text-brand-ink hover:underline">
                    {formatBookingNumber(lead.booking.bookingNumber)}
                  </Link>
                ) : (
                  '—'
                )}
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
