import type { Formatters, Translate } from '@/lib/admin-i18n';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

interface Item {
  id: string;
  action: string;
  createdAt: Date;
  metadata: unknown;
  user: { name: string } | null;
}

function describe(metadata: unknown, t: Translate, f: Formatters): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const m = metadata as Record<string, unknown>;
  const parts: string[] = [];
  if (m.from !== undefined && m.to !== undefined) parts.push(`${String(m.from)} → ${String(m.to)}`);
  if (typeof m.reason === 'string') parts.push(t('activity.reason', { v: m.reason }));
  if (typeof m.overrideReason === 'string') parts.push(t('activity.refundChange', { v: m.overrideReason }));
  if (typeof m.refund === 'number') parts.push(t('activity.refund', { v: f.money(m.refund) }));
  if (Array.isArray(m.fields)) parts.push(t('activity.fields', { v: m.fields.join(', ') }));
  if (typeof m.number === 'string') parts.push(m.number);
  return parts.length ? parts.join('; ') : null;
}

export async function ActivityList({ items }: { items: Item[] }) {
  const { t, f } = await getAdminI18n();
  if (items.length === 0) return <p className="text-text-secondary text-sm">{t('activity.empty')}</p>;
  return (
    <ol className="divide-y divide-border-light text-sm">
      {items.map((item) => {
        const details = describe(item.metadata, t, f);
        return (
          <li key={item.id} className="py-2">
            <div className="flex flex-wrap justify-between gap-x-4">
              <span>
                <span className="font-semibold">{item.user?.name ?? t('activity.system')}</span> — {labelOf(t, 'activity', item.action)}
              </span>
              <time className="text-text-secondary" dateTime={item.createdAt.toISOString()}>
                {f.dateTime(item.createdAt)}
              </time>
            </div>
            {details && <p className="text-text-secondary break-words">{details}</p>}
          </li>
        );
      })}
    </ol>
  );
}
