import Link from 'next/link';
import { TaskKanban } from '@/components/admin/TaskKanban';
import { Badge, EmptyState, Field, PageHeader, Pagination, cardClass, inputClass, linkButtonClass } from '@/components/admin/ui';
import { TASK_PRIORITY_STYLES } from '@/lib/admin/labels';
import { TASK_STATUSES, listTasks, taskFiltersSchema } from '@/lib/admin/production';
import { canWorkOnTask } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { formatBookingNumber } from '@/lib/public/schemas';
import { PRODUCTION_TYPES } from '@/lib/settings-schema';
import { moveTaskAction } from './actions';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

export const metadata = { title: 'Production' };

export default async function ProductionPage(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  const searchParams = await props.searchParams;
  const user = await requirePermission('production:view');
  const { t, f: fmt } = await getAdminI18n();
  const f = taskFiltersSchema.parse(searchParams);
  const [{ items, total, pages }, staff] = await Promise.all([
    listTasks(prisma, f, user),
    prisma.user.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
  ]);
  const now = Date.now();
  const viewLink = (view: string) => {
    const p = new URLSearchParams(Object.entries({ ...searchParams, view, page: undefined }).filter(([, v]) => v) as [string, string][]);
    return `/admin/production?${p}`;
  };

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="Production"
        description={t('pr.zadachiPoZakazam')}
        actions={
          <nav aria-label={t('pr.vid')} className="flex gap-1 bg-white border border-border-light rounded-xl p-1">
            {(['kanban', 'list'] as const).map((v) => (
              <Link
                key={v}
                href={viewLink(v)}
                aria-current={f.view === v ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-lg text-sm ${f.view === v ? 'bg-brand-gradient text-on-brand font-semibold' : 'hover:bg-bg-light'}`}
              >
                {v === 'kanban' ? t('pr.kanban') : t('pr.spisok')}
              </Link>
            ))}
          </nav>
        }
      />

      <form method="get" role="search" className={`${cardClass} grid grid-cols-2 md:grid-cols-5 gap-3 items-end`}>
        <input type="hidden" name="view" value={f.view} />
        <Field id="attention" label={t('ops.attentionTitle')}>
          <select id="attention" name="attention" defaultValue={f.attention ?? ''} className={inputClass}>
            <option value="">{t('common.all')}</option>
            <option value="owner_missing">{t('ops.taskOwnerMissing')}</option>
          </select>
        </Field>
        <Field id="assignee" label={t('pr.ispolnitel')}>
          <select id="assignee" name="assignee" defaultValue={f.assignee ?? ''} className={inputClass}>
            <option value="">{t('pr.vse')}</option>
            <option value="me">{t('pr.moiZadachi')}</option>
            <option value="none">{t('pr.neNaznacheny')}</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="type" label={t('pr.etap')}>
          <select id="type" name="type" defaultValue={f.type ?? ''} className={inputClass}>
            <option value="">{t('pr.vse')}</option>
            {PRODUCTION_TYPES.map((item) => (
              <option key={item} value={item}>
                {labelOf(t, 'taskType', item)}
              </option>
            ))}
          </select>
        </Field>
        {f.view === 'list' && (
          <Field id="status" label={t('pr.status')}>
            <select id="status" name="status" defaultValue={f.status ?? ''} className={inputClass}>
              <option value="">{t('pr.vse')}</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {labelOf(t, 'taskStatus', s)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field id="due" label={t('pr.srok')}>
          <select id="due" name="due" defaultValue={f.due ?? ''} className={inputClass}>
            <option value="">{t('pr.lyuboy')}</option>
            <option value="overdue">{t('pr.prosrochennye')}</option>
            <option value="today">{t('pr.segodnya')}</option>
            <option value="week">{t('pr.blizhayshie7Dney')}</option>
          </select>
        </Field>
        <div className="flex gap-2">
          <button type="submit" className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand">
            {t('pr.pokazat')}
          </button>
          <Link href={`/admin/production?view=${f.view}`} className={linkButtonClass}>
            {t('pr.sbros')}
          </Link>
        </div>
      </form>

      {f.view === 'kanban' ? (
        <TaskKanban
          move={moveTaskAction}
          columns={TASK_STATUSES.map((s) => ({ status: s, label: labelOf(t, 'taskStatus', s) }))}
          tasks={items.map((item) => ({
            id: item.id,
            status: item.status,
            title: item.title,
            typeLabel: labelOf(t, 'taskType', item.type),
            booking: formatBookingNumber(item.booking.bookingNumber),
            client: item.booking.client.name,
            due: item.dueAt ? fmt.dateTime(item.dueAt) : null,
            overdue: Boolean(item.dueAt && item.dueAt.getTime() < now && item.status !== 'DONE'),
            assignee: item.assignedTo?.name ?? null,
            priority: labelOf(t, 'taskPriority', item.priority),
            priorityClass: TASK_PRIORITY_STYLES[item.priority],
            comments: item._count.comments,
            movable: canWorkOnTask(user, item),
          }))}
        />
      ) : (
        <>
          <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
            {items.length === 0 ? (
              <EmptyState>{t('pr.zadachNet')}</EmptyState>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">{t('pr.zadachi')}</caption>
                <thead className="text-left text-text-secondary border-b border-border-light">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('pr.zadacha')}</th>
                    <th scope="col" className="px-4 py-3">{t('pr.zakaz')}</th>
                    <th scope="col" className="px-4 py-3">{t('pr.status')}</th>
                    <th scope="col" className="px-4 py-3">{t('pr.srok')}</th>
                    <th scope="col" className="px-4 py-3">{t('pr.ispolnitel')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light">
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3">
                        <Link href={`/admin/production/${item.id}`} className="font-semibold text-brand-ink hover:underline">
                          {item.title}
                        </Link>
                        <span className="block text-xs text-text-secondary">
                          {labelOf(t, 'taskType', item.type)} · <Badge className={TASK_PRIORITY_STYLES[item.priority]}>{labelOf(t, 'taskPriority', item.priority)}</Badge>
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatBookingNumber(item.booking.bookingNumber)}
                        <span className="block text-xs text-text-secondary">{item.booking.client.name}</span>
                      </td>
                      <td className="px-4 py-3">{labelOf(t, 'taskStatus', item.status)}</td>
                      <td className={`px-4 py-3 whitespace-nowrap ${item.dueAt && item.dueAt.getTime() < now && item.status !== 'DONE' ? 'text-red-700 font-semibold' : ''}`}>
                        {fmt.dateTime(item.dueAt)}
                      </td>
                      <td className="px-4 py-3">{item.assignedTo?.name ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <Pagination basePath="/admin/production" params={searchParams} page={f.page} pages={pages} total={total} />
        </>
      )}
    </div>
  );
}
