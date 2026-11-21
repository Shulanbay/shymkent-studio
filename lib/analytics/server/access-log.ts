import 'server-only';
import type { PrismaClient } from '@prisma/client';
import { logActivity } from '@/lib/activity';
import type { SessionUser } from '@/lib/auth/service';

/** Opening the analytics pages is logged, at most once per user every 30 minutes (no flood on reloads). */
export async function logAnalyticsView(db: PrismaClient, user: SessionUser, page: 'dashboard' | 'diagnostics' | 'spend' | 'export'): Promise<void> {
  const since = new Date(Date.now() - 30 * 60_000);
  const action = page === 'export' ? 'analytics.export' : 'analytics.view';
  const recent = page === 'export' ? null : await db.activityLog.findFirst({ where: { userId: user.id, action, createdAt: { gte: since } }, select: { id: true } });
  if (recent) return;
  await logActivity(db, { userId: user.id, entityType: 'Analytics', action, metadata: { page } }).catch(() => undefined);
}

/** Actions shown in the access journal of the analytics diagnostics page. */
export const ACCESS_LOG_ACTIONS = [
  'auth.login',
  'auth.login.failed',
  'auth.login.rate_limited',
  'auth.logout',
  'auth.email_link.requested',
  'auth.email_link.unknown',
  'analytics.view',
  'analytics.export',
  'analytics.spend.create',
  'analytics.spend.delete',
  'analytics.test_event',
  'user.create',
  'user.invite',
  'user.update',
  'user.password_reset',
];
