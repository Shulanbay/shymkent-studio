'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { actionError, errorState, okState, type ActionState } from '@/lib/admin/action-state';
import { translate } from '@/lib/admin-i18n';
import { getAdminLocale } from '@/lib/admin-i18n/server';
import { AD_PLATFORMS } from '@/lib/analytics/attribution';
import { enabledServerPlatforms, type ServerAnalyticsConfig, type ServerPlatform } from '@/lib/analytics/config';
import { getServerAnalyticsConfig } from '@/lib/marketing/tracking-store';
import { pinterestRequest } from '@/lib/analytics/server/conversions';
import { buildConversionRequest, ga4Request, redactSecrets, sha256Hex, type ServerConversion } from '@/lib/analytics/server/conversions';
import { assertPermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { getSiteUrl } from '@/lib/env';
import { isDryRun } from '@/lib/integrations/config';
import { getTransports } from '@/lib/outbox/transports';
import { isValidDateString } from '@/lib/time';

const day = z.string().refine(isValidDateString, 'Укажите дату');
const optionalInt = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(0).max(100_000_000).optional());

const spendSchema = z
  .object({
    platform: z.enum(AD_PLATFORMS),
    campaign: z.string().trim().max(120).optional().transform((v) => v || null),
    dateFrom: day,
    dateTo: day,
    amount: z.coerce.number().int('Сумма в целых тенге').min(0).max(10_000_000_000),
    clicks: optionalInt,
    impressions: optionalInt,
    note: z.string().trim().max(300).optional().transform((v) => v || null),
  })
  .refine((v) => v.dateFrom <= v.dateTo, { message: 'Дата начала позже даты окончания', path: ['dateTo'] });

export async function createSpendAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await assertPermission('analytics:manage');
    const data = spendSchema.parse(Object.fromEntries(formData));
    const row = await prisma.adSpend.create({ data: { ...data, clicks: data.clicks ?? null, impressions: data.impressions ?? null, createdById: user.id } });
    await logActivity(prisma, {
      userId: user.id,
      entityType: 'AdSpend',
      entityId: row.id,
      action: 'analytics.spend.create',
      metadata: { platform: row.platform, campaign: row.campaign, dateFrom: row.dateFrom, dateTo: row.dateTo, amount: row.amount },
    });
    revalidatePath('/admin/analytics/spend');
    return okState('msg.spendAdded');
  } catch (error) {
    return actionError(error);
  }
}

export async function deleteSpendAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await assertPermission('analytics:manage');
    const id = z.string().min(1).parse(formData.get('id'));
    const row = await prisma.adSpend.delete({ where: { id } });
    await logActivity(prisma, {
      userId: user.id,
      entityType: 'AdSpend',
      entityId: id,
      action: 'analytics.spend.delete',
      metadata: { platform: row.platform, campaign: row.campaign, amount: row.amount },
    });
    revalidatePath('/admin/analytics/spend');
    return okState('msg.spendDeleted');
  } catch (error) {
    return actionError(error);
  }
}

/** Whether a platform has a test mode, so a diagnostic event never counts as a real conversion. */
function testModeOf(platform: ServerPlatform, config: ServerAnalyticsConfig): string | null {
  if (platform === 'meta') return config.meta?.testEventCode ? 'test_event_code' : null;
  if (platform === 'tiktok') return config.tiktok?.testEventCode ? 'test_event_code' : null;
  if (platform === 'reddit') return config.reddit?.testId ? 'test_id' : null;
  if (platform === 'ga4') return 'validation server (/debug/mp/collect)';
  if (platform === 'pinterest') return '?test=true';
  return null;
}

/**
 * Sends one test conversion to every configured server-side platform that has
 * a test mode. Platforms without a test code are skipped, so tests never
 * inflate real conversion numbers.
 */
export async function sendTestConversionsAction(): Promise<ActionState> {
  try {
    const user = await assertPermission('analytics:manage');
    const config = await getServerAnalyticsConfig();
    const platforms = enabledServerPlatforms(config);
    if (!platforms.length) return errorState('msg.noServer');
    const locale = await getAdminLocale();
    const tr = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
    const conversion: ServerConversion = {
      event: 'booking_completed',
      eventId: `test-${randomUUID()}`,
      eventTime: new Date(),
      sourceUrl: `${getSiteUrl()}/book`,
      value: 1000,
      currency: 'KZT',
      orderId: 'SS-TEST',
      contentId: 'pro',
      contentName: 'Test',
      clickIds: {},
      browserIds: { userAgent: 'Mozilla/5.0 (diagnostics) ShymkentStudio/1.0', gaClientId: '1234567890.1234567890' },
      hashedEmail: sha256Hex('diagnostics@shymkent.studio'),
      consentAnalytics: true,
      consentAds: true,
    };
    const transports = getTransports();
    const results: string[] = [];
    for (const platform of platforms) {
      const mode = testModeOf(platform, config);
      if (!mode) {
        results.push(tr('msg.testSkipped', { p: platform }));
        continue;
      }
      try {
        const request =
          platform === 'ga4'
            ? ga4Request({ ...conversion, event: 'booking_confirmed' }, config.ga4!, true)
            : platform === 'pinterest'
              ? pinterestRequest(conversion, config.pinterest!, true)
              : buildConversionRequest(platform, conversion, config);
        results.push(`${platform}: ${await transports.sendConversion(request)} (${mode})`);
      } catch (error) {
        results.push(tr('msg.testError', { p: platform, e: redactSecrets(error instanceof Error ? error.message : String(error), config).slice(0, 200) }));
      }
    }
    await logActivity(prisma, { userId: user.id, entityType: 'Analytics', action: 'analytics.test_event', metadata: { results, dryRun: isDryRun() } });
    revalidatePath('/admin/analytics/diagnostics');
    return { ok: true, message: `${isDryRun() ? tr('msg.testDry') : ''}${results.join('; ')}` };
  } catch (error) {
    return actionError(error);
  }
}
