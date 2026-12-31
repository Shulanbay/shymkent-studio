import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { ActivityList } from '@/components/admin/ActivityList';
import { Badge, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import { TOUR_STATUS_STYLES, TOUR_TRANSITIONS } from '@/lib/admin/labels';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatKzPhone } from '@/lib/phone';
import { formatTourNumber } from '@/lib/public/schemas';
import { rescheduleTourAction, tourNotesAction, tourStatusAction } from '../actions';
import { generateSlots } from '@/lib/availability';
import { loadTourBusy } from '@/lib/bookings/shared';
import { getWorkingHours } from '@/lib/settings';
import { todayInStudio } from '@/lib/time';
import { Field } from '@/components/admin/ui';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('trd.tur') };
}

export default async function TourDetailPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ rd?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const user = await requirePermission('tours:view');
  const { t, f: fmt } = await getAdminI18n();
  const canManage = hasPermission(user.role, 'tours:manage');
  const canSeeClients = hasPermission(user.role, 'clients:view');
  const tour = await prisma.tourRequest.findUnique({ where: { id: params.id }, include: { client: true } });
  if (!tour) notFound();
  const rescheduleDate = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.rd ?? '') ? searchParams.rd! : undefined;
  const canReschedule = canManage && (tour.status === 'NEW' || tour.status === 'CONFIRMED');
  let slots: { time: string }[] = [];
  if (canReschedule && rescheduleDate) {
    const hours = await getWorkingHours(prisma);
    slots = generateSlots({
      date: rescheduleDate,
      durationMinutes: hours.tour.durationMinutes,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      stepMinutes: hours.tour.slotStepMinutes,
      busy: await loadTourBusy(prisma, rescheduleDate, tour.id),
      hours,
      now: new Date(),
      ignoreLeadAndHorizon: true,
    });
  }
  const activity = await prisma.activityLog.findMany({
    where: { entityType: 'TourRequest', entityId: tour.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { user: { select: { name: true } } },
  });

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <Link href="/admin/tours" className="text-sm text-text-secondary hover:underline">
          {t('trd.vseTury')}
        </Link>
        <h1 className="text-2xl md:text-3xl font-bold flex flex-wrap items-center gap-3 mt-1">
          {t('trd.title', { n: formatTourNumber(tour.requestNumber) })} <Badge className={TOUR_STATUS_STYLES[tour.status]}>{labelOf(t, 'tourStatus', tour.status)}</Badge>
        </h1>
        <p className="text-text-secondary text-sm mt-1">{t('trd.created', { d: fmt.dateTime(tour.createdAt) })}</p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <section className={cardClass} aria-labelledby="when-h">
          <h2 id="when-h" className="text-lg font-bold mb-3">
            {t('trd.kogda')}
          </h2>
          <p className="font-semibold">
            {fmt.date(tour.scheduledAt)}, {fmt.time(tour.scheduledAt)}–{fmt.time(tour.scheduledEnd)}
          </p>
          <p className="text-sm text-text-secondary">{t('trd.formatLine', { v: tour.format ? labelOf(t, 'tourFormat', tour.format) : t('trd.neUkazan') })}</p>
          <p className="text-sm text-text-secondary">{t('trd.consent', { d: fmt.dateTime(tour.consentAt) })}</p>
          {canManage && TOUR_TRANSITIONS[tour.status].length > 0 && (
            <ActionForm action={tourStatusAction} className="flex flex-wrap gap-2 mt-4">
              <input type="hidden" name="tourId" value={tour.id} />
              {TOUR_TRANSITIONS[tour.status].map((s) => (
                <button
                  key={s}
                  type="submit"
                  name="status"
                  value={s}
                  className="px-3 py-1.5 rounded-xl text-sm font-semibold border border-border-light bg-white hover:border-brand"
                >
                  → {labelOf(t, 'tourStatus', s)}
                </button>
              ))}
            </ActionForm>
          )}
        </section>

        <section className={cardClass} aria-labelledby="client-h">
          <h2 id="client-h" className="text-lg font-bold mb-3">
            {t('trd.klient')}
          </h2>
          <p className="font-semibold">{tour.client.name}</p>
          <p className="text-sm">{formatKzPhone(tour.client.normalizedPhone)}</p>
          {tour.client.email ? <p className="text-sm break-all">{tour.client.email}</p> : <p className="rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900 p-3 mt-2">{t('ops.missingEmailHandoff')}</p>}
          <p className="text-sm text-text-secondary">{t('bkd.language', { l: tour.locale === 'KK' ? t('trd.kazahskiy') : t('trd.russkiy') })}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <a
              href={`https://wa.me/${tour.client.normalizedPhone.replace('+', '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className={linkButtonClass}
            >
              {t('ops.manualWhatsApp')}
            </a>
            {canSeeClients && (
              <Link href={`/admin/clients/${tour.client.id}`} className={linkButtonClass}>
                {t('trd.kartochkaKlienta')}
              </Link>
            )}
          </div>
        </section>
      </div>

      {canReschedule && (
        <section className={cardClass} aria-labelledby="resched-h">
          <h2 id="resched-h" className="text-lg font-bold mb-1">
            {t('trd.perenosTura')}
          </h2>
          <p className="text-sm text-text-secondary mb-3">{t('trd.turyNePeresekayutsya')}</p>
          <form method="get" className="flex flex-wrap items-end gap-2 mb-3">
            <Field id="rd" label={t('trd.novayaData')}>
              <input id="rd" name="rd" type="date" defaultValue={rescheduleDate ?? todayInStudio()} className={inputClass} />
            </Field>
            <button type="submit" className={linkButtonClass}>
              {t('trd.pokazatVremya')}
            </button>
          </form>
          {rescheduleDate &&
            (slots.length === 0 ? (
              <p className="text-sm text-text-secondary">{t('trd.svobodnogoVremeniNet')}</p>
            ) : (
              <ActionForm action={rescheduleTourAction}>
                <input type="hidden" name="tourId" value={tour.id} />
                <input type="hidden" name="date" value={rescheduleDate} />
                <fieldset>
                  <legend className="text-xs font-semibold mb-2">{t('bkd.timeOn', { d: fmt.day(rescheduleDate) })}</legend>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 mb-3">
                    {slots.map((slot) => (
                      <label
                        key={slot.time}
                        className="text-center py-1.5 border border-border-light rounded-lg text-sm cursor-pointer has-[:checked]:bg-brand-gradient has-[:checked]:text-on-brand focus-within:ring-2 focus-within:ring-brand-strong"
                      >
                        <input type="radio" name="time" value={slot.time} required className="sr-only" />
                        {slot.time}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <SubmitButton>{t('trd.perenesti')}</SubmitButton>
              </ActionForm>
            ))}
        </section>
      )}

      <section className={cardClass} aria-labelledby="notes-h">
        <h2 id="notes-h" className="text-lg font-bold mb-3">
          {t('trd.zametki')}
        </h2>
        <ActionForm action={tourNotesAction} className="space-y-3">
          <input type="hidden" name="tourId" value={tour.id} />
          <label htmlFor="notes" className="sr-only">
            {t('trd.zametki')}
          </label>
          <textarea id="notes" name="notes" rows={4} maxLength={5000} defaultValue={tour.notes ?? ''} disabled={!canManage} className={inputClass} />
          {canManage && <SubmitButton>{t('trd.sohranit')}</SubmitButton>}
        </ActionForm>
      </section>

      <section className={cardClass} aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-lg font-bold mb-3">
          {t('trd.istoriya')}
        </h2>
        <ActivityList items={activity} />
      </section>
    </div>
  );
}
