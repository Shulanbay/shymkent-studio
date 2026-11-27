import Link from 'next/link';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { ReportTable } from '@/components/admin/analytics/ReportTable';
import { cardClass, PageHeader } from '@/components/admin/ui';
import { isMessageKey, type MessageKey } from '@/lib/admin-i18n';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { visitorJourney } from '@/lib/analytics/server/reports-detail';
import { reportContext } from '@/lib/analytics/server/report-context';
import { prisma } from '@/lib/db';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('ar.visitors.title') };
}
export const dynamic = 'force-dynamic';

export default async function VisitorJourneyPage(props: { params: Promise<{ id: string }> }) {
  const { t, f, query } = await reportContext({});
  const { id } = await props.params;
  const visitorId = decodeURIComponent(id);
  const journey = /^[\w-]{8,64}$/.test(visitorId) ? await visitorJourney(prisma, visitorId) : null;
  const platformName = (p: string) => (isMessageKey(`platform.${p}`) ? t(`platform.${p}` as MessageKey) : p);
  const eventName = (n: string) => (isMessageKey(`ev.${n}`) ? t(`ev.${n}` as MessageKey) : n);
  if (!journey) {
    return (
      <div className="max-w-5xl space-y-6">
        <PageHeader title={t('ar.visitors.title')} />
        <p className={cardClass}>{t('errors.notFound')}</p>
      </div>
    );
  }
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title={t('ar.visitorN', { id: visitorId.slice(-6).toUpperCase() })}
        description={t('ar.journey.desc')}
        actions={
          <Link href="/admin/analytics/visitors" className="text-sm underline underline-offset-2">
            {t('ar.journey.back')}
          </Link>
        }
      />
      <AnalyticsNav active="/admin/analytics/visitors" query={query} />
      <div className="grid gap-6 lg:grid-cols-2">
        <ReportTable
          caption={t('ar.journey.buttons')}
          head={[t('ar.button'), t('ar.clicks')]}
          rows={journey.buttonClicks.map((b) => [
            <span key="b">
              {b.label || b.buttonId} <code className="text-xs text-text-secondary">{b.buttonId}</code>
            </span>,
            f.number(b.clicks),
          ])}
          empty={t('ar.journey.noClicks')}
        />
        <ReportTable
          caption={t('ar.journey.requests')}
          head={[t('an.t.number'), t('common.status'), t('common.date')]}
          rows={journey.requests.map((r) => [
            r.number,
            r.kind === 'booking' ? labelOf(t, 'bookingStatus', r.status) : r.kind === 'tour' ? labelOf(t, 'tourStatus', r.status) : labelOf(t, 'leadStatus', r.status),
            f.dateTime(r.createdAt),
          ])}
          empty={t('ar.journey.noRequests')}
        />
      </div>
      {journey.sessions.map((s) => (
        <ReportTable
          key={s.id}
          caption={t('ar.journey.session', { d: f.dateTime(s.startedAt), src: `${platformName(s.platform)}${s.campaign ? ` · ${s.campaign}` : ''}` })}
          note={`${t('ar.journey.landing')}: ${s.landingPath}${s.source ? ` · ${s.source}` : ''}${s.medium ? ` / ${s.medium}` : ''}${s.device ? ` · ${t(`ar.device.${s.device}` as MessageKey)}` : ''}`}
          head={[t('common.time'), t('ar.event'), t('ar.page'), t('ar.detail')]}
          rows={s.events.map((e) => [f.time(e.at), eventName(e.name), <code key="p" className="text-xs break-all">{e.path}</code>, e.label || e.buttonId || e.detail || '—'])}
          empty={t('ar.empty')}
        />
      ))}
    </div>
  );
}
