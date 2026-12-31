import Link from 'next/link';
import { ActivityList } from '@/components/admin/ActivityList';
import { Badge, Field, cardClass, inputClass } from '@/components/admin/ui';
import { BOOKING_STATUS_STYLES, TOUR_STATUS_STYLES } from '@/lib/admin/labels';
import type { Formatters, Translate } from '@/lib/admin-i18n';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import {
  leadStats,
  percentChange,
  popularServices,
  previousPeriod,
  receivables,
  repeatClients,
  resolvePeriod,
  revenue,
  roomUtilization,
} from '@/lib/admin/metrics';
import { bookingAttentionWhere, leadAttentionWhere, taskAttentionWhere } from '@/lib/admin/operations-routing';
import { INACTIVE_BOOKING_STATUSES } from '@/lib/admin/production';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission, requireUser } from '@/lib/auth/session';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { formatBookingNumber, formatTourNumber } from '@/lib/public/schemas';
import { getWorkingHours } from '@/lib/settings';
import { addDays, studioDayRange, todayInStudio } from '@/lib/time';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.overview') };
}

const PERIODS = ['today', 'yesterday', '7d', '30d', 'month', 'prev_month', 'custom'] as const;

function Change({ value, t, f }: { value: number | null; t: Translate; f: Formatters }) {
  if (value === null) return <span className="text-xs text-text-secondary">{t('common.noComparison')}</span>;
  return (
    <span className={`text-xs font-semibold ${value > 0 ? 'text-green-700' : value < 0 ? 'text-red-700' : 'text-text-secondary'}`}>{t('common.changePrev', { value: f.change(value) })}</span>
  );
}

function Kpi({ label, value, href, sub, alert }: { label: string; value: string | number; href?: string; sub?: React.ReactNode; alert?: boolean }) {
  const inner = (
    <>
      <dt className="text-xs sm:text-sm text-text-secondary">{label}</dt>
      <dd className={`text-2xl sm:text-3xl font-bold mt-1 ${alert ? 'text-red-700' : ''}`}>{value}</dd>
      {sub && <dd className="mt-1">{sub}</dd>}
    </>
  );
  return href ? (
    <Link href={href} className={`${cardClass} block hover:border-brand`}>
      {inner}
    </Link>
  ) : (
    <div className={cardClass}>{inner}</div>
  );
}

export default async function AdminDashboardPage(props: { searchParams: Promise<{ period?: string; from?: string; to?: string }> }) {
  const searchParams = await props.searchParams;
  // Analysts (analytics only) land on the marketing dashboard instead of "forbidden".
  const current = await requireUser();
  if (!hasPermission(current.role, 'dashboard:view') && hasPermission(current.role, 'analytics:view')) redirect('/admin/analytics');
  const user = await requirePermission('dashboard:view');
  const { t, f, locale } = await getAdminI18n();
  const roomName = (r: { nameRu: string; nameKk?: string | null }) => (locale === 'kk' && r.nameKk ? r.nameKk : r.nameRu);
  const can = {
    money: hasPermission(user.role, 'payments:manage'),
    leads: hasPermission(user.role, 'leads:view'),
    bookings: hasPermission(user.role, 'bookings:view'),
    calendar: hasPermission(user.role, 'calendar:view'),
    tours: hasPermission(user.role, 'tours:view'),
    production: hasPermission(user.role, 'production:view'),
    integrations: hasPermission(user.role, 'integrations:view'),
    activity: hasPermission(user.role, 'activity:view'),
  };
  const period = resolvePeriod(searchParams);
  const prev = previousPeriod(period);
  const now = new Date();
  const today = todayInStudio(now);
  const todayRange = studioDayRange(today);
  const thisMonth = resolvePeriod({ period: 'month' }, now);
  const lastMonth = resolvePeriod({ period: 'prev_month' }, now);
  const hours = await getWorkingHours(prisma);
  const skip = <T,>(value: T) => Promise.resolve(value);

  const [
    periodRevenue,
    prevRevenue,
    monthRevenue,
    lastMonthRevenue,
    debts,
    leads,
    prevLeads,
    newRequests,
    awaiting,
    todayShoots,
    upcomingTours,
    overdueTasks,
    utilization,
    repeat,
    services,
    failedJobs,
    activity,
    completedShoots,
  ] = await Promise.all([
    can.money ? revenue(prisma, period.from, period.to) : skip(null),
    can.money ? revenue(prisma, prev.from, prev.to) : skip(null),
    can.money ? revenue(prisma, thisMonth.from, thisMonth.to) : skip(null),
    can.money ? revenue(prisma, lastMonth.from, lastMonth.to) : skip(null),
    can.money ? receivables(prisma) : skip(null),
    can.leads ? leadStats(prisma, period) : skip(null),
    can.leads ? leadStats(prisma, prev) : skip(null),
    can.bookings ? prisma.booking.count({ where: { status: 'REQUESTED' } }) : skip(0),
    can.bookings ? prisma.booking.count({ where: { status: { in: ['REQUESTED', 'CONTACTED', 'PENDING_PAYMENT'] }, startAt: { gte: now } } }) : skip(0),
    can.calendar
      ? prisma.booking.findMany({
          where: { startAt: { gte: todayRange.start, lt: todayRange.end }, status: { not: 'CANCELLED' } },
          orderBy: { startAt: 'asc' },
          include: { client: { select: { name: true } }, room: { select: { nameRu: true, nameKk: true, color: true } } },
        })
      : skip([]),
    can.tours
      ? prisma.tourRequest.findMany({
          where: { scheduledAt: { gte: now, lt: studioDayRange(addDays(today, 7)).end }, status: { in: ['NEW', 'CONFIRMED'] } },
          orderBy: { scheduledAt: 'asc' },
          take: 8,
          include: { client: { select: { name: true } } },
        })
      : skip([]),
    can.production ? prisma.productionTask.count({ where: { status: { not: 'DONE' }, dueAt: { lt: now }, booking: { status: { notIn: [...INACTIVE_BOOKING_STATUSES] } } } }) : skip(0),
    can.calendar ? roomUtilization(prisma, period, hours) : skip([]),
    can.bookings ? repeatClients(prisma, period) : skip(null),
    can.bookings ? popularServices(prisma, period) : skip([]),
    can.integrations ? prisma.integrationJob.count({ where: { status: 'FAILED' } }) : skip(0),
    can.activity ? prisma.activityLog.findMany({ orderBy: { createdAt: 'desc' }, take: 12, include: { user: { select: { name: true } } } }) : skip([]),
    can.bookings ? prisma.booking.count({ where: { status: 'COMPLETED', startAt: { gte: period.from, lt: period.to } } }) : skip(0),
  ]);

  const queue = [
    ...(hasPermission(user.role, 'bookings:manage') ? [
      { key: 'ops.bookingEmailMissing' as const, href: '/admin/bookings?attention=email_missing', count: prisma.booking.count({ where: bookingAttentionWhere('email_missing', now) }) },
      { key: 'ops.bookingOwnerMissing' as const, href: '/admin/bookings?attention=owner_missing', count: prisma.booking.count({ where: bookingAttentionWhere('owner_missing', now) }) },
    ] : []),
    ...(hasPermission(user.role, 'leads:manage') ? [
      { key: 'ops.leadOverdue' as const, href: '/admin/leads?view=table&attention=overdue&sort=next_contact', count: prisma.lead.count({ where: leadAttentionWhere('overdue', now) }) },
      { key: 'ops.leadDeadlineMissing' as const, href: '/admin/leads?view=table&attention=no_deadline', count: prisma.lead.count({ where: leadAttentionWhere('no_deadline', now) }) },
      { key: 'ops.leadOwnerMissing' as const, href: '/admin/leads?view=table&attention=owner_missing', count: prisma.lead.count({ where: leadAttentionWhere('owner_missing', now) }) },
    ] : []),
    ...(hasPermission(user.role, 'production:manage') ? [
      { key: 'ops.taskOwnerMissing' as const, href: '/admin/production?view=list&attention=owner_missing', count: prisma.productionTask.count({ where: taskAttentionWhere() }) },
    ] : []),
  ];
  const queueCounts = await Promise.all(queue.map(async (item) => ({ ...item, count: await item.count })));

  return (
    <div className="space-y-6 max-w-7xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">{t('ov.hello', { name: user.name })}</h1>
          <p className="text-text-secondary mt-1 text-sm">
            {t(`period.${period.key}`)}: {f.day(period.firstDay)} — {f.day(period.lastDay)} (Asia/Almaty)
          </p>
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2" aria-label={t('ov.period')}>
          <Field id="period" label={t('ov.period')}>
            <select id="period" name="period" defaultValue={period.key} className={inputClass}>
              {PERIODS.map((k) => (
                <option key={k} value={k}>
                  {t(`period.${k}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="from" label={t('ov.s')}>
            <input id="from" name="from" type="date" defaultValue={period.key === 'custom' ? period.firstDay : ''} className={inputClass} />
          </Field>
          <Field id="to" label={t('ov.po')}>
            <input id="to" name="to" type="date" defaultValue={period.key === 'custom' ? period.lastDay : ''} className={inputClass} />
          </Field>
          <button type="submit" className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand">
            {t('ov.pokazat')}
          </button>
        </form>
      </div>

      {queueCounts.length > 0 && (
        <section aria-labelledby="attention-heading" className="space-y-3">
          <div>
            <h2 id="attention-heading" className="text-lg font-bold">{t('ops.attentionTitle')}</h2>
            <p className="text-sm text-text-secondary">{t('ops.attentionNote')}</p>
          </div>
          <dl className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {queueCounts.map((item) => <Kpi key={item.key} label={t(item.key)} value={item.count} href={item.href} alert={item.count > 0} />)}
          </dl>
        </section>
      )}

      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {can.leads && leads && prevLeads && (
          <Kpi label={t('ov.novyeLidyZa')} value={leads.total} href="/admin/leads" sub={<Change t={t} f={f} value={percentChange(leads.total, prevLeads.total)} />} />
        )}
        {can.bookings && <Kpi label={t('ov.novyeZayavki')} value={newRequests} href="/admin/bookings?status=REQUESTED" />}
        {can.bookings && <Kpi label={t('ov.zhdutPodtverzhdeniyaIli')} value={awaiting} href="/admin/bookings" />}
        {can.calendar && <Kpi label={t('ov.semokSegodnya')} value={todayShoots.length} href="/admin/calendar" />}
        {can.bookings && <Kpi label={t('ov.zavershenoSemokZa')} value={completedShoots} href="/admin/bookings?status=COMPLETED" />}
        {can.money && periodRevenue && prevRevenue && (
          <Kpi
            label={t('ov.vyruchkaZaPeriod')}
            value={f.money(periodRevenue.net)}
            href="/admin/payments"
            sub={
              <>
                <Change t={t} f={f} value={percentChange(periodRevenue.net, prevRevenue.net)} />
                {periodRevenue.outgoing > 0 && <span className="block text-xs text-text-secondary">{t('ov.refunds', { v: f.money(periodRevenue.outgoing) })}</span>}
              </>
            }
          />
        )}
        {can.money && monthRevenue && lastMonthRevenue && (
          <Kpi
            label={t('ov.vyruchkaTekuschiyProshlyy')}
            value={f.money(monthRevenue.net)}
            sub={<span className="text-xs text-text-secondary">{t('ov.lastMonth', { v: f.money(lastMonthRevenue.net) })}</span>}
          />
        )}
        {can.money && debts && (
          <Kpi
            label={t('ov.neOplachenoChastichno')}
            value={`${debts.unpaid} / ${debts.partial}`}
            href="/admin/payments?view=debts"
            sub={<span className="text-xs text-text-secondary">{t('ov.outstanding', { v: f.money(debts.outstanding) })}</span>}
            alert={debts.outstanding > 0}
          />
        )}
        {can.production && <Kpi label={t('ov.prosrochennyeZadachi')} value={overdueTasks} href="/admin/production?due=overdue&view=list" alert={overdueTasks > 0} />}
        {can.leads && leads && (
          <Kpi
            label={t('ov.konversiyaLidov')}
            value={leads.conversion === null ? '—' : `${leads.conversion}%`}
            sub={<span className="text-xs text-text-secondary">{t('ov.leadsWon', { won: leads.won, total: leads.total, lost: leads.lost })}</span>}
          />
        )}
        {can.bookings && repeat && (
          <Kpi
            label={t('ov.povtornyeKlienty')}
            value={repeat.percent === null ? '—' : `${repeat.percent}%`}
            sub={<span className="text-xs text-text-secondary">{t('ov.repeat', { n: repeat.repeat, total: repeat.total })}</span>}
          />
        )}
        {can.integrations && <Kpi label={t('ov.oshibkiIntegratsiy')} value={failedJobs} href="/admin/integrations" alert={failedJobs > 0} />}
      </dl>

      <div className="grid lg:grid-cols-2 gap-6">
        {can.calendar && (
          <section className={cardClass} aria-labelledby="util-h">
            <h2 id="util-h" className="text-lg font-bold mb-3">
              {t('ov.zagruzkaKomnatZa')}
            </h2>
            <ul className="space-y-3">
              {utilization.map((r) => (
                <li key={r.id} className="text-sm">
                  <div className="flex justify-between">
                    <span className="inline-flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: r.color }} aria-hidden="true" />
                      {roomName(r)}
                    </span>
                    <span className="text-text-secondary">
                      {f.percent(r.percent)} · {t('ov.hoursOf', { a: Math.round(r.bookedMinutes / 60), b: Math.round(r.openMinutes / 60) })}
                    </span>
                  </div>
                  <div className="h-2 bg-bg-light rounded-full mt-1 overflow-hidden" role="presentation">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, r.percent ?? 0)}%`, backgroundColor: r.color }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {can.bookings && (
          <section className={cardClass} aria-labelledby="services-h">
            <h2 id="services-h" className="text-lg font-bold mb-3">
              {t('ov.populyarnyeTarifyZa')}
            </h2>
            {services.length === 0 ? (
              <p className="text-sm text-text-secondary">{t('ov.zakazovZaPeriod')}</p>
            ) : (
              <ul className="divide-y divide-border-light text-sm">
                {services.map((s) => (
                  <li key={s.name} className="py-2 flex justify-between gap-2">
                    <span>{s.name}</span>
                    <span className="text-text-secondary whitespace-nowrap">
                      {t('ov.ordersShort', { n: s.count })} · {f.money(s.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {can.calendar && (
          <section className={cardClass} aria-labelledby="today-h">
            <h2 id="today-h" className="text-lg font-bold mb-3">
              {t('ov.semkiSegodnya')}
            </h2>
            {todayShoots.length === 0 ? (
              <p className="text-sm text-text-secondary">{t('ov.segodnyaSemokNet')}</p>
            ) : (
              <ul className="divide-y divide-border-light text-sm">
                {todayShoots.map((b) => (
                  <li key={b.id} className="py-2 flex flex-wrap items-center gap-3">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: b.room.color }} aria-hidden="true" />
                    <span className="font-semibold w-24">
                      {f.time(b.startAt)}–{f.time(b.endAt)}
                    </span>
                    {can.bookings ? (
                      <Link href={`/admin/bookings/${b.id}`} className="flex-1 hover:underline min-w-0">
                        {formatBookingNumber(b.bookingNumber)} · {b.client.name} · {roomName(b.room)}
                      </Link>
                    ) : (
                      <span className="flex-1">
                        {b.client.name} · {roomName(b.room)}
                      </span>
                    )}
                    <Badge className={BOOKING_STATUS_STYLES[b.status]}>{labelOf(t, 'bookingStatus', b.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {can.tours && (
          <section className={cardClass} aria-labelledby="tours-h">
            <h2 id="tours-h" className="text-lg font-bold mb-3">
              {t('ov.upcomingTours')}
            </h2>
            {upcomingTours.length === 0 ? (
              <p className="text-sm text-text-secondary">{t('ov.zaplanirovannyhTurovNet')}</p>
            ) : (
              <ul className="divide-y divide-border-light text-sm">
                {upcomingTours.map((tour) => (
                  <li key={tour.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/admin/tours/${tour.id}`} className="hover:underline">
                      {f.dateTime(tour.scheduledAt)} · {formatTourNumber(tour.requestNumber)} · {tour.client.name}
                    </Link>
                    <Badge className={TOUR_STATUS_STYLES[tour.status]}>{labelOf(t, 'tourStatus', tour.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {can.activity && (
        <section aria-labelledby="activity-heading" className={cardClass}>
          <h2 id="activity-heading" className="text-lg font-bold mb-4">
            {t('ov.poslednieDeystviya')}
          </h2>
          <ActivityList items={activity} />
        </section>
      )}
    </div>
  );
}
