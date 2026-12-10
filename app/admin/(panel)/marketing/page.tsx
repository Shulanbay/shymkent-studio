import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { AnalyticsNav } from '@/components/admin/analytics/AnalyticsNav';
import { TrackingEditor } from '@/components/admin/marketing/TrackingEditor';
import { cardClass, inputClass, linkButtonClass, PageHeader } from '@/components/admin/ui';
import type { MessageKey } from '@/lib/admin-i18n';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { SECRET_FIELDS, type SecretField } from '@/lib/marketing/tracking';
import { getTrackingSettings, secretStatus } from '@/lib/marketing/tracking-store';
import { saveSecretAction, saveTrackingAction } from './actions';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.marketing') };
}
export const dynamic = 'force-dynamic';

const ENV_ID_KEYS = [
  'NEXT_PUBLIC_GTM_ID',
  'NEXT_PUBLIC_GA4_MEASUREMENT_ID',
  'NEXT_PUBLIC_GOOGLE_ADS_ID',
  'NEXT_PUBLIC_META_PIXEL_ID',
  'NEXT_PUBLIC_TIKTOK_PIXEL_ID',
  'NEXT_PUBLIC_REDDIT_PIXEL_ID',
  'NEXT_PUBLIC_PINTEREST_TAG_ID',
  'NEXT_PUBLIC_X_PIXEL_ID',
];

/** Secret groups by platform; the server Conversions API needs them. */
const SECRET_GROUPS: { title: string; fields: SecretField[] }[] = [
  { title: 'Google Analytics 4 (Measurement Protocol)', fields: ['GA4_API_SECRET'] },
  { title: 'Meta Conversions API (Facebook · Instagram · Threads)', fields: ['META_CAPI_ACCESS_TOKEN', 'META_TEST_EVENT_CODE'] },
  { title: 'TikTok Events API', fields: ['TIKTOK_EVENTS_API_ACCESS_TOKEN', 'TIKTOK_TEST_EVENT_CODE'] },
  { title: 'Reddit Conversions API', fields: ['REDDIT_CONVERSIONS_ACCESS_TOKEN', 'REDDIT_TEST_ID'] },
  { title: 'Pinterest Conversions API', fields: ['PINTEREST_AD_ACCOUNT_ID', 'PINTEREST_CONVERSIONS_ACCESS_TOKEN'] },
  { title: 'X (Twitter) Conversions API', fields: ['X_ADS_CONSUMER_KEY', 'X_ADS_CONSUMER_SECRET', 'X_ADS_ACCESS_TOKEN', 'X_ADS_ACCESS_TOKEN_SECRET'] },
];

const STATUS_KEY: Record<'crm' | 'env', MessageKey> = { crm: 'mk.secret.crm', env: 'mk.secret.env' };

export default async function MarketingPage() {
  await requirePermission('marketing:manage');
  const { t } = await getAdminI18n();
  const [settings, status] = await Promise.all([getTrackingSettings(prisma), secretStatus(prisma)]);
  const envIds = Object.fromEntries(ENV_ID_KEYS.map((k) => [k, process.env[k]?.trim() || null]));
  // Every field must be listed in exactly one group.
  const grouped = new Set(SECRET_GROUPS.flatMap((g) => g.fields));
  const rest = SECRET_FIELDS.filter((f) => !grouped.has(f));

  return (
    <div className="max-w-5xl space-y-8">
      <PageHeader
        title={t('nav.marketing')}
        description={t('mk.description')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/analytics/diagnostics" className={linkButtonClass}>
              {t('mk.toDiagnostics')}
            </Link>
            <Link href="/admin/marketing/landings" className={linkButtonClass}>
              {t('nav.landings')}
            </Link>
          </div>
        }
      />

      <AnalyticsNav active="/admin/marketing" />

      <p className="rounded-xl border border-border-light bg-white p-3 text-sm text-text-secondary">{t('mk.consentNote')}</p>

      <ActionForm action={saveTrackingAction}>
        <TrackingEditor initial={settings} envIds={envIds} />
      </ActionForm>

      <section className={cardClass} aria-labelledby="mk-secrets">
        <h2 id="mk-secrets" className="mb-1 text-lg font-bold">
          {t('mk.secrets')}
        </h2>
        <p className="mb-4 text-xs text-text-secondary">{t('mk.secrets.hint')}</p>
        <div className="space-y-6">
          {[...SECRET_GROUPS, ...(rest.length ? [{ title: '…', fields: rest }] : [])].map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 text-sm font-bold">{group.title}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {group.fields.map((field) => {
                  const st = status[field];
                  return (
                    <ActionForm key={field} action={saveSecretAction} resetOnSuccess className="rounded-xl border border-border-light p-3">
                      <input type="hidden" name="field" value={field} />
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor={`sec-${field}`} className="font-mono text-xs font-semibold">
                          {field}
                        </label>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}
                          data-testid={`secret-status-${field}`}
                        >
                          {st ? t(STATUS_KEY[st]) : t('mk.secret.none')}
                        </span>
                      </div>
                      <input
                        id={`sec-${field}`}
                        name="value"
                        type="password"
                        autoComplete="new-password"
                        spellCheck={false}
                        placeholder={st ? '••••••••' : ''}
                        className={inputClass}
                      />
                      <div className="mt-2 flex flex-wrap gap-2">
                        <SubmitButton variant="secondary">{t('common.save')}</SubmitButton>
                        {st === 'crm' && (
                          <SubmitButton variant="danger" name="op" value="clear" confirm={t('mk.secret.clearConfirm', { name: field })}>
                            {t('mk.secret.clear')}
                          </SubmitButton>
                        )}
                      </div>
                    </ActionForm>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
