import { canOwnRoute, routeForTask } from '@/lib/admin/operations-routing';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { ActivityList } from '@/components/admin/ActivityList';
import { Badge, Field, cardClass, inputClass } from '@/components/admin/ui';
import {
  TASK_PRIORITY_STYLES,
  } from '@/lib/admin/labels';
import { TASK_PRIORITIES, TASK_STATUSES, parseChecklist, isInactiveBooking } from '@/lib/admin/production';
import { canWorkOnTask, hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatBookingNumber } from '@/lib/public/schemas';
import { utcToZoned } from '@/lib/time';
import { commentTaskAction, updateTaskAction } from '../actions';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('prd.zadacha') };
}

const toLocalInput = (d: Date | null) => {
  if (!d) return '';
  const z = utcToZoned(d);
  return `${z.date}T${z.time}`;
};

export default async function TaskPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requirePermission('production:view');
  const { t, f: fmt, locale } = await getAdminI18n();
  const nameOf = (x: { nameRu: string; nameKk: string }) => (locale === 'kk' ? x.nameKk : x.nameRu);
  const task = await prisma.productionTask.findUnique({
    where: { id: params.id },
    include: {
      assignedTo: { select: { id: true, name: true } },
      booking: { select: { id: true, bookingNumber: true, status: true, startAt: true, paymentStatus: true, materialsUrl: true, client: { select: { name: true } }, service: { select: { nameRu: true, nameKk: true } }, room: { select: { nameRu: true, nameKk: true } } } },
      comments: { orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } },
    },
  });
  if (!task) notFound();
  const frozen = isInactiveBooking(task.booking.status);
  const canWork = canWorkOnTask(user, task) && !frozen;
  const canManage = hasPermission(user.role, 'production:manage');
  const canOpenBooking = hasPermission(user.role, 'bookings:view');
  const checklist = parseChecklist(task.checklist);
  const [staff, activity] = await Promise.all([
    canManage ? prisma.user.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, role: true, active: true } }) : Promise.resolve([]),
    prisma.activityLog.findMany({
      where: { entityType: 'ProductionTask', entityId: task.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { user: { select: { name: true } } },
    }),
  ]);
  const overdue = !frozen && task.dueAt && task.dueAt.getTime() < Date.now() && task.status !== 'DONE';

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <Link href="/admin/production" className="text-sm text-text-secondary hover:underline">
          ← Production
        </Link>
        <h1 className="text-2xl md:text-3xl font-bold mt-1">{task.title}</h1>
        <p className="text-sm text-text-secondary flex flex-wrap gap-2 items-center mt-1">
          {labelOf(t, 'taskType', task.type)} · {labelOf(t, 'taskStatus', task.status)} ·{' '}
          <Badge className={TASK_PRIORITY_STYLES[task.priority]}>{labelOf(t, 'taskPriority', task.priority)}</Badge>
          <span className={overdue ? 'text-red-700 font-semibold' : ''}>{t('prd.dueAt', { d: fmt.dateTime(task.dueAt) })}</span>
          · {task.assignedTo?.name ?? t('prd.neNaznachen')}
        </p>
        {frozen && (
          <p className="text-sm mt-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            {t('prd.zakazOtmenenIli')}
          </p>
        )}
        {!canWork && !frozen && <p className="text-sm mt-2 text-text-secondary">{t('prd.tolkoProsmotrZadacha')}</p>}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section className={cardClass} aria-labelledby="work-h">
            <h2 id="work-h" className="text-lg font-bold mb-3">
              {t('prd.rabota')}
            </h2>
            <ActionForm action={updateTaskAction} className="space-y-4">
              <input type="hidden" name="taskId" value={task.id} />
              <input type="hidden" name="checklistPresent" value="1" />
              <Field id="status" label={t('prd.status')}>
                <select id="status" name="status" defaultValue={task.status} disabled={!canWork} className={inputClass}>
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {labelOf(t, 'taskStatus', s)}
                    </option>
                  ))}
                </select>
              </Field>
              <fieldset>
                <legend className="text-xs font-semibold mb-2">{t('prd.chekList')}</legend>
                {checklist.length === 0 && <p className="text-sm text-text-secondary">{t('prd.punktovNet')}</p>}
                <ul className="space-y-1">
                  {checklist.map((item, i) => (
                    <li key={i}>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name={`check-${i}`} defaultChecked={item.done} disabled={!canWork} className="w-4 h-4" />
                        <span className={item.done ? 'line-through text-text-secondary' : ''}>{item.text}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                {canWork && (
                  <div className="mt-2">
                    <label htmlFor="newItem" className="sr-only">
                      {t('prd.novyyPunkt')}
                    </label>
                    <input id="newItem" name="newItem" maxLength={200} placeholder={t('prd.dobavitPunkt')} className={inputClass} />
                  </div>
                )}
              </fieldset>
              <Field id="materialsUrl" label={t('prd.ssylkaNaMaterialy')}>
                <input id="materialsUrl" name="materialsUrl" type="url" defaultValue={task.materialsUrl ?? ''} maxLength={1000} disabled={!canWork} placeholder="https://drive.google.com/…" className={inputClass} />
              </Field>
              <Field id="notes" label={t('prd.vnutrennieZametki')}>
                <textarea id="notes" name="notes" rows={3} maxLength={5000} defaultValue={task.notes ?? ''} disabled={!canWork} className={inputClass} />
              </Field>
              {task.type === 'DELIVERY' && (
                <p className="text-xs text-text-secondary">
                  {t('prd.readyHint')}
                </p>
              )}
              {canManage && (
                <div className="grid sm:grid-cols-2 gap-3 border-t border-border-light pt-4">
                  <Field id="title" label={t('prd.nazvanie')}>
                    <input id="title" name="title" defaultValue={task.title} maxLength={120} className={inputClass} />
                  </Field>
                  <Field id="assignedToId" label={t('prd.ispolnitel')}>
                    <select id="assignedToId" name="assignedToId" defaultValue={task.assignedToId ?? ''} className={inputClass}>
                      <option value="">{t('prd.neNaznachen2')}</option>
                      {staff.filter((s) => canOwnRoute(s, routeForTask(task.type))).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field id="dueAt" label={t('prd.srokVremyaAlmaty')}>
                    <input id="dueAt" name="dueAt" type="datetime-local" defaultValue={toLocalInput(task.dueAt)} className={inputClass} />
                  </Field>
                  <Field id="priority" label={t('prd.prioritet')}>
                    <select id="priority" name="priority" defaultValue={task.priority} className={inputClass}>
                      {TASK_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {labelOf(t, 'taskPriority', p)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}
              {canWork && <SubmitButton>{t('prd.sohranit')}</SubmitButton>}
            </ActionForm>
          </section>

          <section className={cardClass} aria-labelledby="comments-h">
            <h2 id="comments-h" className="text-lg font-bold mb-3">
              {t('prd.kommentarii')}
            </h2>
            {task.comments.length === 0 ? (
              <p className="text-sm text-text-secondary mb-3">{t('prd.kommentarievNet')}</p>
            ) : (
              <ul className="space-y-3 mb-4">
                {task.comments.map((c) => (
                  <li key={c.id} className="text-sm">
                    <p className="text-xs text-text-secondary">
                      {c.user?.name ?? t('prd.sotrudnik')} · {fmt.dateTime(c.createdAt)}
                    </p>
                    <p className="whitespace-pre-wrap break-words">{c.body}</p>
                  </li>
                ))}
              </ul>
            )}
            {canWork && (
              <ActionForm action={commentTaskAction} resetOnSuccess className="space-y-2">
                <input type="hidden" name="taskId" value={task.id} />
                <label htmlFor="body" className="sr-only">
                  {t('prd.kommentariy')}
                </label>
                <textarea id="body" name="body" rows={2} required maxLength={2000} className={inputClass} />
                <SubmitButton variant="secondary">{t('prd.dobavitKommentariy')}</SubmitButton>
              </ActionForm>
            )}
          </section>

          <section className={cardClass} aria-labelledby="hist-h">
            <h2 id="hist-h" className="text-lg font-bold mb-3">
              {t('prd.istoriya')}
            </h2>
            <ActivityList items={activity} />
          </section>
        </div>

        <section className={`${cardClass} h-fit`} aria-labelledby="booking-h">
          <h2 id="booking-h" className="text-lg font-bold mb-2">
            {t('prd.zakaz')}
          </h2>
          <p className="font-semibold">
            {canOpenBooking ? (
              <Link href={`/admin/bookings/${task.booking.id}`} className="text-brand-ink hover:underline">
                {formatBookingNumber(task.booking.bookingNumber)}
              </Link>
            ) : (
              formatBookingNumber(task.booking.bookingNumber)
            )}
          </p>
          <p className="text-sm">{task.booking.client.name}</p>
          <p className="text-sm text-text-secondary">
            {nameOf(task.booking.service)} · {nameOf(task.booking.room)}
          </p>
          <p className="text-sm text-text-secondary">{t('prd.shootAt', { d: fmt.dateTime(task.booking.startAt) })}</p>
          <p className="text-sm text-text-secondary">{t('prd.payment', { v: labelOf(t, 'paymentStatus', task.booking.paymentStatus) })}</p>
          <p className="mt-2">
            <Link href={`/admin/production?booking=${task.booking.id}&view=list`} className="text-sm text-brand-ink hover:underline">
              {t('prd.vseZadachiZakaza')}
            </Link>
          </p>
        </section>
      </div>
    </div>
  );
}
