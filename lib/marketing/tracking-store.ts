import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';
import { unstable_cache } from 'next/cache';
import { logActivity } from '@/lib/activity';
import { cspGroups, type PublicAnalyticsConfig, type ServerAnalyticsConfig } from '@/lib/analytics/config';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { prisma } from '@/lib/db';
import { getAuthSecret } from '@/lib/env';
import { log } from '@/lib/log';
import {
  EMPTY_TRACKING,
  SECRET_FIELDS,
  SETTING_KEY_TRACKING,
  SETTING_KEY_TRACKING_SECRETS,
  TRACKING_CACHE_TAG,
  activeSnippets,
  mergedPublicConfig,
  mergedServerConfig,
  trackingSettingsSchema,
  type SecretField,
  type TrackingSettings,
  type TrackingSnippet,
} from './tracking';

type Db = PrismaClient | Prisma.TransactionClient;

export async function getTrackingSettings(db: Db = prisma): Promise<TrackingSettings> {
  const row = await db.setting.findUnique({ where: { key: SETTING_KEY_TRACKING } }).catch(() => null);
  const parsed = trackingSettingsSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : EMPTY_TRACKING;
}

/** Stored secrets: field → encrypted value. */
async function readEncryptedSecrets(db: Db): Promise<Partial<Record<SecretField, string>>> {
  const row = await db.setting.findUnique({ where: { key: SETTING_KEY_TRACKING_SECRETS } }).catch(() => null);
  const value = (row?.value ?? {}) as Record<string, unknown>;
  const out: Partial<Record<SecretField, string>> = {};
  for (const f of SECRET_FIELDS) if (typeof value[f] === 'string') out[f] = value[f] as string;
  return out;
}

async function decryptedSecrets(db: Db): Promise<Partial<Record<SecretField, string>>> {
  const enc = await readEncryptedSecrets(db);
  const out: Partial<Record<SecretField, string>> = {};
  for (const [f, v] of Object.entries(enc)) {
    try {
      out[f as SecretField] = decryptSecret(v, getAuthSecret());
    } catch {
      log.warn('tracking.secret_unreadable', { field: f });
    }
  }
  return out;
}

/** Which secrets are set (in the CRM or the environment) — never their values. */
export async function secretStatus(db: Db = prisma): Promise<Record<SecretField, 'crm' | 'env' | null>> {
  const enc = await readEncryptedSecrets(db);
  const out = {} as Record<SecretField, 'crm' | 'env' | null>;
  for (const f of SECRET_FIELDS) out[f] = enc[f] ? 'crm' : process.env[f]?.trim() ? 'env' : null;
  return out;
}

// Server config is read on every conversion job: keep it for a short while in memory.
let serverCache: { at: number; value: ServerAnalyticsConfig } | null = null;
const SERVER_TTL_MS = 30_000;

export async function getServerAnalyticsConfig(db: Db = prisma): Promise<ServerAnalyticsConfig> {
  if (serverCache && Date.now() - serverCache.at < SERVER_TTL_MS) return serverCache.value;
  const [settings, secrets] = await Promise.all([getTrackingSettings(db), decryptedSecrets(db)]);
  const value = mergedServerConfig(process.env, settings, secrets);
  serverCache = { at: Date.now(), value };
  return value;
}

/** Last loaded server config (for synchronous redaction of error messages). */
export function cachedServerConfig(): ServerAnalyticsConfig | null {
  return serverCache?.value ?? null;
}

export function invalidateTrackingCache() {
  serverCache = null;
}

export interface PublicTracking {
  config: PublicAnalyticsConfig;
  snippets: TrackingSnippet[];
}

/** What the public site needs: ids, consent mode, click-id params and the active global snippets. */
export const getPublicTracking = unstable_cache(
  async (): Promise<PublicTracking> => {
    const settings = await getTrackingSettings(prisma);
    const config = mergedPublicConfig(process.env, settings);
    config.extraClickParams = [...new Set([...config.extraClickParams, ...settings.customClickIdParams])];
    return { config, snippets: activeSnippets(settings.snippets) };
  },
  ['public-tracking'],
  { tags: [TRACKING_CACHE_TAG], revalidate: 300 },
);

/**
 * Runtime config read by the middleware (through /api/public/site-config):
 * published landing slugs and the CSP host groups / extra hosts.
 */
export const getSiteRuntimeConfig = unstable_cache(
  async () => {
    const [settings, landings] = await Promise.all([
      getTrackingSettings(prisma),
      prisma.landingPage.findMany({ where: { isPublished: true }, select: { slug: true, locale: true } }).catch(() => []),
    ]);
    const pub = mergedPublicConfig(process.env, settings);
    return {
      landings: landings.map((l) => ({ slug: l.slug, locale: l.locale === 'kk' ? 'kk' : 'ru' })),
      vendors: cspGroups(pub),
      cspHosts: settings.cspHosts,
    };
  },
  ['site-runtime-config'],
  { tags: [TRACKING_CACHE_TAG, 'landings'], revalidate: 60 },
);

/** Names of what changed (never codes or secrets) for the activity journal. */
function diffSummary(before: TrackingSettings, after: TrackingSettings): string[] {
  const changed: string[] = [];
  for (const key of Object.keys(after) as (keyof TrackingSettings)[]) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changed.push(key);
  }
  return changed;
}

export async function saveTrackingSettings(db: PrismaClient, actorId: string, input: unknown): Promise<TrackingSettings> {
  const value = trackingSettingsSchema.parse(input);
  await db.$transaction(async (tx) => {
    const before = await getTrackingSettings(tx);
    await tx.setting.upsert({
      where: { key: SETTING_KEY_TRACKING },
      create: { key: SETTING_KEY_TRACKING, value: value as unknown as Prisma.InputJsonValue, updatedById: actorId },
      update: { value: value as unknown as Prisma.InputJsonValue, updatedById: actorId },
    });
    await logActivity(tx, {
      userId: actorId,
      entityType: 'Setting',
      entityId: SETTING_KEY_TRACKING,
      action: 'marketing.tracking.update',
      metadata: { changed: diffSummary(before, value), snippets: value.snippets.map((s) => ({ name: s.name, enabled: s.enabled, category: s.category })) },
    });
  });
  invalidateTrackingCache();
  return value;
}

/** Sets (value) or clears (null) one server token. The value is encrypted with AUTH_SECRET and never shown again. */
export async function saveTrackingSecret(db: PrismaClient, actorId: string, field: SecretField, value: string | null): Promise<void> {
  if (!(SECRET_FIELDS as readonly string[]).includes(field)) throw new Error('Unknown secret field');
  const clean = value?.trim() ?? '';
  if (value !== null && (clean.length < 3 || clean.length > 2000)) throw new Error('Invalid secret value');
  await db.$transaction(async (tx) => {
    const current = await readEncryptedSecrets(tx);
    const next = { ...current };
    if (value === null) delete next[field];
    else next[field] = encryptSecret(clean, getAuthSecret());
    await tx.setting.upsert({
      where: { key: SETTING_KEY_TRACKING_SECRETS },
      create: { key: SETTING_KEY_TRACKING_SECRETS, value: next, updatedById: actorId },
      update: { value: next, updatedById: actorId },
    });
    await logActivity(tx, { userId: actorId, entityType: 'Setting', entityId: SETTING_KEY_TRACKING_SECRETS, action: value === null ? 'marketing.secret.clear' : 'marketing.secret.set', metadata: { field } });
  });
  invalidateTrackingCache();
}
