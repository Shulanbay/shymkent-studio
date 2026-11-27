import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { BrowserDiagnostics } from '@/components/admin/analytics/BrowserDiagnostics';
import { cardClass, PageHeader } from '@/components/admin/ui';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { enabledBrowserPlatforms } from '@/lib/analytics/config';
import { getPublicTracking, getServerAnalyticsConfig } from '@/lib/marketing/tracking-store';
import { PLATFORM_LABELS } from '@/lib/analytics/events';
import { ACCESS_LOG_ACTIONS, logAnalyticsView } from '@/lib/analytics/server/access-log';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { isDryRun } from '@/lib/integrations/config';
import { sendTestConversionsAction } from '../actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('dg.metaTitle') };
}
export const dynamic = 'force-dynamic';

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${ok ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}>{children}</span>;
}

export default async function AnalyticsDiagnosticsPage() {
  const user = await requirePermission('analytics:view');
  const { t, f } = await getAdminI18n();
  await logAnalyticsView(prisma, user, 'diagnostics');
  const tracking = await getPublicTracking();
  const pub = tracking.config;
  const srv = await getServerAnalyticsConfig();
  const browser = new Set(enabledBrowserPlatforms(pub));
  const canManage = hasPermission(user.role, 'analytics:manage');
  const canSeeLog = hasPermission(user.role, 'activity:view');
  const notSet = (name: string) => t('dg.notSet', { name });
  const yes = (extra?: string | false) => `${t('dg.yes')}${extra ? ` (${extra})` : ''}`;

  const rows: { name: string; browser: boolean | null; server: boolean | null; note: string }[] = [
    { name: PLATFORM_LABELS.gtm, browser: browser.has('gtm'), server: null, note: pub.gtmId ? t('dg.container', { id: pub.gtmId }) : notSet('NEXT_PUBLIC_GTM_ID') },
    {
      name: PLATFORM_LABELS.ga4,
      browser: browser.has('ga4'),
      server: Boolean(srv.ga4),
      note: pub.ga4Id ? t('dg.ga4Note', { id: pub.ga4Id, state: srv.ga4 ? t('dg.secretSet', { name: 'GA4_API_SECRET' }) : notSet('GA4_API_SECRET') }) : notSet('NEXT_PUBLIC_GA4_MEASUREMENT_ID'),
    },
    {
      name: PLATFORM_LABELS.google_ads,
      browser: browser.has('google_ads'),
      server: null,
      note: pub.googleAds
        ? t('dg.adsNote', { id: pub.googleAds.id, labels: Object.keys(pub.googleAds.labels).join(', ') || t('dg.notSetPlural'), ec: pub.googleAds.enhancedConversions ? t('dg.on') : t('dg.off') })
        : notSet('NEXT_PUBLIC_GOOGLE_ADS_ID'),
    },
    {
      name: PLATFORM_LABELS.meta,
      browser: browser.has('meta'),
      server: Boolean(srv.meta),
      note: pub.metaPixelId
        ? t('dg.pixelNote', { id: pub.metaPixelId, api: 'Conversions API', state: srv.meta ? yes(`${srv.meta.apiVersion}${srv.meta.testEventCode ? `, ${t('dg.testCodeSet')}` : ''}`) : notSet('META_CAPI_ACCESS_TOKEN') })
        : notSet('NEXT_PUBLIC_META_PIXEL_ID'),
    },
    {
      name: PLATFORM_LABELS.tiktok,
      browser: browser.has('tiktok'),
      server: Boolean(srv.tiktok),
      note: pub.tiktokPixelId
        ? t('dg.pixelNote', { id: pub.tiktokPixelId, api: 'Events API', state: srv.tiktok ? yes(Boolean(srv.tiktok.testEventCode) && t('dg.testCodeSet')) : notSet('TIKTOK_EVENTS_API_ACCESS_TOKEN') })
        : notSet('NEXT_PUBLIC_TIKTOK_PIXEL_ID'),
    },
    {
      name: PLATFORM_LABELS.reddit,
      browser: browser.has('reddit'),
      server: Boolean(srv.reddit),
      note: pub.redditPixelId
        ? t('dg.pixelNote', { id: pub.redditPixelId, api: 'Conversions API v3', state: srv.reddit ? yes(Boolean(srv.reddit.testId) && 'test_id') : notSet('REDDIT_CONVERSIONS_ACCESS_TOKEN') })
        : t('dg.redditNever', { name: 'NEXT_PUBLIC_REDDIT_PIXEL_ID' }),
    },
    {
      name: PLATFORM_LABELS.pinterest,
      browser: browser.has('pinterest'),
      server: Boolean(srv.pinterest),
      note: pub.pinterestTagId
        ? t('dg.pixelNote', { id: pub.pinterestTagId, api: 'Conversions API', state: srv.pinterest ? yes() : notSet('PINTEREST_CONVERSIONS_ACCESS_TOKEN / PINTEREST_AD_ACCOUNT_ID') })
        : notSet('Pinterest Tag ID'),
    },
    {
      name: PLATFORM_LABELS.x,
      browser: browser.has('x'),
      server: Boolean(srv.x),
      note: pub.x
        ? t('dg.xNote', { id: pub.x.pixelId, events: Object.keys(pub.x.events).join(', ') || t('dg.notSetPlural'), state: srv.x ? yes(`v${srv.x.apiVersion}`) : t('dg.xKeysMissing') })
        : notSet('NEXT_PUBLIC_X_PIXEL_ID'),
    },
  ];

  const [jobs, log, sessions24h, events24h] = await Promise.all([
    prisma.integrationJob.findMany({
      where: { type: 'marketing.conversion' },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, status: true, payload: true, providerRef: true, lastError: true, createdAt: true, attempts: true },
    }),
    canSeeLog
      ? prisma.activityLog.findMany({ where: { action: { in: ACCESS_LOG_ACTIONS } }, orderBy: { createdAt: 'desc' }, take: 60, include: { user: { select: { name: true } } } })
      : Promise.resolve([]),
    prisma.analyticsSession.count({ where: { startedAt: { gte: new Date(Date.now() - 86_400_000) } } }).catch(() => null),
    prisma.analyticsEvent.count({ where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } } }).catch(() => null),
  ]);

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader
        title={t('dg.metaTitle')}
        description={t('dg.desc')}
        actions={
          <Link href="/admin/analytics" className="text-sm underline underline-offset-2">
            {t('dg.back')}
          </Link>
        }
      />

      <AnalyticsNav active="/admin/analytics/diagnostics" />

      <section className={`${cardClass} overflow-x-auto`} aria-labelledby="integrations">
        <h2 id="integrations" className="mb-3 text-lg font-bold">
          {t('dg.integrations')}
        </h2>
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-xs text-text-secondary">
              <th className="py-2 pr-3">{t('dg.platform')}</th>
              <th className="py-2 pr-3">{t('dg.browser')}</th>
              <th className="py-2 pr-3">{t('dg.server')}</th>
              <th className="py-2 pr-3">{t('dg.details')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-border-light last:border-0">
                <td className="py-2 pr-3 font-semibold">{r.name}</td>
                <td className="py-2 pr-3">{r.browser === null ? '—' : <Status ok={r.browser}>{r.browser ? t('dg.connected') : t('dg.notConfigured')}</Status>}</td>
                <td className="py-2 pr-3">{r.server === null ? '—' : <Status ok={r.server}>{r.server ? t('dg.connected') : t('dg.serverNotConfigured')}</Status>}</td>
                <td className="py-2 pr-3 text-xs text-text-secondary break-words">{r.note}</td>
              </tr>
            ))}
            {tracking.snippets.map((sn) => (
              <tr key={sn.id} className="border-b border-border-light">
                <td className="py-2 pr-3 font-semibold">
                  {sn.name}
                  {sn.platform ? <span className="font-normal text-text-secondary"> · {sn.platform}</span> : null}
                </td>
                <td className="py-2 pr-3">
                  <Status ok>{t('dg.connected')}</Status>
                </td>
                <td className="py-2 pr-3">—</td>
                <td className="py-2 pr-3 text-xs text-text-secondary">{t('dg.snippetNote', { place: sn.placement, consent: t(`mk.cat.${sn.category}`) })}</td>
              </tr>
            ))}
            <tr>
              <td className="py-2 pr-3 font-semibold">{t('dg.firstParty')}</td>
              <td className="py-2 pr-3">
                <Status ok={pub.firstParty}>{pub.firstParty ? t('dg.enabled') : t('dg.disabled')}</Status>
              </td>
              <td className="py-2 pr-3">—</td>
              <td className="py-2 pr-3 text-xs text-text-secondary">
                {t('dg.last24', { s: sessions24h === null ? t('dg.na') : f.number(sessions24h), e: events24h === null ? t('dg.na') : f.number(events24h) })}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-xs text-text-secondary">
          {t('dg.consentMode', { mode: pub.consentMode === 'advanced' ? t('dg.modeAdvanced') : t('dg.modeBasic') })}{' '}
          {t('dg.serverMode', { mode: isDryRun() ? t('dg.dryRun') : t('dg.live') })} {t('dg.hashed', { state: srv.sendHashedUserData ? t('dg.hashedOn') : t('dg.hashedOff') })}
        </p>
        {canManage && (
          <div className="mt-4 border-t border-border-light pt-4">
            <ActionForm action={sendTestConversionsAction}>
              <SubmitButton variant="secondary" pendingLabel={t('dg.sending')}>
                {t('dg.sendTest')}
              </SubmitButton>
            </ActionForm>
            <p className="mt-2 text-xs text-text-secondary">{t('dg.testHint')}</p>
          </div>
        )}
      </section>

      <section className={cardClass} aria-labelledby="browser">
        <h2 id="browser" className="mb-3 text-lg font-bold">
          {t('dg.thisBrowser')}
        </h2>
        <BrowserDiagnostics />
      </section>

      <section className={`${cardClass} overflow-x-auto`} aria-labelledby="server-events">
        <h2 id="server-events" className="mb-3 text-lg font-bold">
          {t('dg.serverEvents')}
        </h2>
        {jobs.length === 0 ? (
          <p className="text-sm text-text-secondary">{t('dg.serverEventsEmpty')}</p>
        ) : (
          <table className="w-full min-w-[640px] text-xs">
            <thead>
              <tr className="border-b border-border-light text-left text-text-secondary">
                <th className="py-1 pr-2">{t('common.created')}</th>
                <th className="py-1 pr-2">{t('dg.event')}</th>
                <th className="py-1 pr-2">{t('dg.platform')}</th>
                <th className="py-1 pr-2">{t('common.status')}</th>
                <th className="py-1 pr-2">{t('dg.result')}</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => {
                const p = (j.payload ?? {}) as { event?: string; platform?: string };
                return (
                  <tr key={j.id} className="border-b border-border-light">
                    <td className="py-1 pr-2">{f.dateTime(j.createdAt)}</td>
                    <td className="py-1 pr-2">{p.event}</td>
                    <td className="py-1 pr-2">{p.platform}</td>
                    <td className="py-1 pr-2">
                      {j.status} {j.attempts > 1 ? t('dg.attempts', { n: j.attempts }) : ''}
                    </td>
                    <td className="py-1 pr-2 break-all">{j.lastError ?? j.providerRef ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {canSeeLog && (
        <section className={`${cardClass} overflow-x-auto`} aria-labelledby="access-log">
          <h2 id="access-log" className="mb-3 text-lg font-bold">
            {t('dg.accessLog')}
          </h2>
          <p className="mb-3 text-xs text-text-secondary">{t('dg.accessHint')}</p>
          <table className="w-full min-w-[640px] text-xs">
            <thead>
              <tr className="border-b border-border-light text-left text-text-secondary">
                <th className="py-1 pr-2">{t('common.time')}</th>
                <th className="py-1 pr-2">{t('dg.staff')}</th>
                <th className="py-1 pr-2">{t('dg.action')}</th>
              </tr>
            </thead>
            <tbody>
              {log.map((l) => (
                <tr key={l.id} className="border-b border-border-light">
                  <td className="py-1 pr-2">{f.dateTime(l.createdAt)}</td>
                  <td className="py-1 pr-2">{l.user?.name ?? '—'}</td>
                  <td className="py-1 pr-2">{labelOf(t, 'activity', l.action)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
