import Link from 'next/link';
import type { IntegrationJobStatus, Prisma } from '@prisma/client';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, EmptyState, PageHeader, cardClass, linkButtonClass } from '@/components/admin/ui';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { validateEnv } from '@/lib/env-schema';
import { getIntegrationConfig, isDryRun } from '@/lib/integrations/config';
import { checkReadiness } from '@/lib/readiness';
import { getIntegrationSwitches } from '@/lib/settings';
import { isMessageKey } from '@/lib/admin-i18n';
import { processQueueAction, retryJobAction } from './actions';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import type { MessageKey } from '@/lib/admin-i18n';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.integrations') };
}

const STATUS_STYLES: Record<IntegrationJobStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  PROCESSING: 'bg-sky-100 text-sky-800',
  COMPLETED: 'bg-green-100 text-green-800',
  FAILED: 'bg-red-100 text-red-800',
};

const FILTERS: Record<string, { label: MessageKey; where: Prisma.IntegrationJobWhereInput }> = {
  problems: { label: 'int.trebuyutVnimaniya', where: { OR: [{ status: 'FAILED' }, { status: 'PENDING', attempts: { gt: 0 } }] } },
  pending: { label: 'int.vOcheredi', where: { status: { in: ['PENDING', 'PROCESSING'] } } },
  completed: { label: 'int.vypolnennye', where: { status: 'COMPLETED' } },
  all: { label: 'int.vse', where: {} },
};

export default async function IntegrationsPage(props: { searchParams: Promise<{ f?: string; retried?: string }> }) {
  const { t, f: fmt } = await getAdminI18n();
  const searchParams = await props.searchParams;
  await requirePermission('integrations:view');
  const filterKey = searchParams.f && FILTERS[searchParams.f] ? searchParams.f : 'problems';
  const [jobs, counts, readiness, switches, lastDone, oldestDue] = await Promise.all([
    prisma.integrationJob.findMany({ where: FILTERS[filterKey].where, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.integrationJob.groupBy({ by: ['status'], _count: { _all: true } }),
    checkReadiness(prisma),
    getIntegrationSwitches(prisma),
    prisma.integrationJob.findFirst({ where: { status: 'COMPLETED' }, orderBy: { completedAt: 'desc' }, select: { completedAt: true } }),
    prisma.integrationJob.findFirst({ where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: 'asc' }, select: { nextAttemptAt: true } }),
  ]);
  const envReport = validateEnv();
  // A due job waiting > 10 min means neither the cron nor the worker is running.
  const queueStalled = oldestDue ? Date.now() - oldestDue.nextAttemptAt.getTime() > 10 * 60_000 : false;
  const count = (s: IntegrationJobStatus) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const config = getIntegrationConfig();
  const entityHref = (j: { entityType: string; entityId: string }) =>
    j.entityType === 'Booking' ? `/admin/bookings/${j.entityId}` : `/admin/tours/${j.entityId}`;

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader
        title={t('int.ocheredIntegratsiy')}
        description={t('int.pismaGoogleCalendar')}
        actions={
          <ActionForm action={processQueueAction}>
            <SubmitButton pendingLabel={t('int.obrabotka')}>{t('int.obrabotatOcheredSeychas')}</SubmitButton>
          </ActionForm>
        }
      />

      {searchParams.retried === 'ok' && (
        <p role="status" className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
          {t('int.povtorVypolnenUspeshno')}
        </p>
      )}
      {searchParams.retried === 'failed' && (
        <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          {t('int.povtorNeUdalsya')}
        </p>
      )}
      <section className={`${cardClass} grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm`} aria-label={t('int.nastroykaIntegratsiy')}>
        {[
          ['Email', config.email ? (config.adminEmail ? t('int.emailOn', { to: config.adminEmail }) : t('int.noAdminEmail')) : t('int.neNastroen')],
          ['Google Calendar', config.calendar ? t('int.vklyuchen') : t('int.neNastroen')],
          ['Google Sheets', config.sheets ? t('int.vklyuchenDopolnitelnayaKopiy') : t('int.neNastroen')],
          [t('int.rezhim'), isDryRun() ? t('int.dryRunVneshnie') : t('int.rabochiy')],
        ].map(([k, v]) => (
          <div key={k}>
            <p className="text-text-secondary">{k}</p>
            <p className="font-semibold break-words">{v}</p>
          </div>
        ))}
      </section>

      <section className={cardClass} aria-labelledby="health-h">
        <h2 id="health-h" className="text-lg font-bold mb-3">
          {t('int.sostoyanieSistemy')}
        </h2>
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
          {[
            [t('int.bazaDannyh'), readiness.checks.database === 'ok', readiness.checks.database === 'ok' ? t('int.dostupna') : t('int.nedostupna')],
            [t('int.migratsii'), readiness.checks.migrations === 'ok', readiness.checks.migrations === 'ok' ? t('int.vsePrimeneny') : t('int.estNeprimenennyeVypolnite')],
            [t('int.config'), envReport.errors.length === 0, envReport.errors.length === 0 ? t('int.noErrors') : t('int.errorsN', { n: envReport.errors.length })],
            [
              t('int.oplataKartoyHalyk'),
              envReport.integrations.cardPayments,
              envReport.integrations.cardPayments
                ? process.env.EPAY_MODE?.trim() === 'production'
                  ? t('int.podklyuchena')
                  : t('int.testovyyRezhimDengi')
                : t('int.nePodklyuchenaEpay'),
            ],
            [t('int.chasovoyPoyas'), readiness.checks.timezone === 'ok', readiness.checks.timezone === 'ok' ? 'Asia/Almaty, UTC+5' : t('int.ustarevshieDannyeChasovyh')],
            [
              t('int.ochered'),
              !queueStalled,
              queueStalled ? t('int.zadachiZhdutBolshe') : oldestDue ? t('int.estZadachiK') : t('int.netProsrochennyhZadach'),
            ],
            [t('int.poslednyayaUspeshnayaOtpravk'), true, lastDone?.completedAt ? fmt.dateTime(lastDone.completedAt) : t('int.escheNeBylo')],
            [
              t('int.vklyuchenoVCrm'),
              true,
              [switches.email && 'email', switches.calendar && 'Calendar', switches.sheets && 'Sheets'].filter(Boolean).join(', ') || t('int.vseVyklyucheno'),
            ],
          ].map(([label, ok, text]) => (
            <li key={String(label)} className="flex items-start gap-2">
              <span aria-hidden="true" className={ok ? 'text-green-700' : 'text-red-700'}>
                {ok ? '●' : '▲'}
              </span>
              <span>
                <span className="text-text-secondary">{label}: </span>
                <span className={`font-semibold ${ok ? '' : 'text-red-700'}`}>{text}</span>
              </span>
            </li>
          ))}
        </ul>
        {(envReport.errors.length > 0 || envReport.warnings.length > 0) && (
          <ul className="mt-4 space-y-1 text-sm">
            {envReport.errors.map((e) => (
              <li key={e} className="text-red-700">
                ✗ {e}
              </li>
            ))}
            {envReport.warnings.map((w) => (
              <li key={w} className="text-amber-800">
                ! {w}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-text-secondary">{t('int.publichnyeProverkiDlya')}</p>
      </section>

      <dl className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {(['PENDING', 'PROCESSING', 'FAILED', 'COMPLETED'] as const).map((s) => (
          <div key={s} className={cardClass}>
            <dt>
              <Badge className={STATUS_STYLES[s]}>{s}</Badge>
            </dt>
            <dd className="text-2xl font-bold mt-2">{count(s)}</dd>
          </div>
        ))}
      </dl>

      <nav aria-label={t('int.filtr')} className="flex flex-wrap gap-2">
        {Object.entries(FILTERS).map(([key, f]) => (
          <Link
            key={key}
            href={`/admin/integrations?f=${key}`}
            aria-current={key === filterKey ? 'page' : undefined}
            className={key === filterKey ? 'px-4 py-2 rounded-xl text-sm font-semibold bg-brand-gradient text-on-brand' : linkButtonClass}
          >
            {t(f.label)}
          </Link>
        ))}
      </nav>

      <div className={`${cardClass} p-0 md:p-0 overflow-x-auto`}>
        {jobs.length === 0 ? (
          <EmptyState>{t('int.zadachNet')}</EmptyState>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">{t('int.zadachiIntegratsiy')}</caption>
            <thead className="text-left text-text-secondary border-b border-border-light">
              <tr>
                <th scope="col" className="px-4 py-3">{t('int.zadacha')}</th>
                <th scope="col" className="px-4 py-3">{t('int.status')}</th>
                <th scope="col" className="px-4 py-3">{t('int.popytki')}</th>
                <th scope="col" className="px-4 py-3">{t('int.oshibka')}</th>
                <th scope="col" className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {jobs.map((j) => (
                <tr key={j.id} className="align-top">
                  <td className="px-4 py-3">
                    <span className="font-semibold">{isMessageKey(`job.${j.type}`) ? t(`job.${j.type}` as MessageKey) : j.type}</span>
                    <br />
                    <Link href={entityHref(j)} className="text-brand-ink hover:underline text-xs">
                      {t(j.entityType === 'Booking' ? 'int.openBooking' : 'int.openTour')}
                    </Link>
                    <span className="block text-xs text-text-secondary">{t('tr.created', { d: fmt.dateTime(j.createdAt) })}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Badge className={STATUS_STYLES[j.status]}>
                      {j.status === 'COMPLETED' && j.providerRef?.startsWith('skipped:')
                        ? t(j.providerRef.includes('cancelled') ? 'int.skippedCancelled' : j.providerRef.includes('rescheduled') ? 'int.skippedMoved' : 'int.skipped')
                        : t(`jobStatus.${j.status}`)}
                    </Badge>
                    {j.status === 'PENDING' && j.attempts > 0 && (
                      <span className="block text-xs text-text-secondary mt-1">{t('int.retryAt', { d: fmt.dateTime(j.nextAttemptAt) })}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {j.attempts} / {j.maxAttempts}
                  </td>
                  <td className="px-4 py-3 max-w-md">
                    <span className="break-words text-xs text-red-800">{j.lastError ?? '—'}</span>
                  </td>
                  <td className="px-4 py-3">
                    {(j.status === 'FAILED' || j.status === 'PENDING') && (
                      <ActionForm action={retryJobAction}>
                        <input type="hidden" name="jobId" value={j.id} />
                        <SubmitButton variant="secondary" pendingLabel="…">
                          {t('int.povtorit')}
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
    </div>
  );
}
