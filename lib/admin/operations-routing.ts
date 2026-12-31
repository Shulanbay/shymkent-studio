import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';
import { hasPermission, canWorkOnTask, type Role } from '@/lib/auth/permissions';
import { getOperationsRouting, getWorkingHours } from '@/lib/settings';
import { OPERATIONS_ROUTES, type OperationsRoute, type OperationsRouting, type WorkingHours } from '@/lib/settings-schema';
import { addDays, isoWeekday, utcToZoned, zonedTimeToUtc } from '@/lib/time';
import { RuleError } from './errors';

type Db = PrismaClient | Prisma.TransactionClient;
export type RoutingUser = { id: string; role: Role; active: boolean };

export function canOwnRoute(user: RoutingUser, route: OperationsRoute): boolean {
  if (!user.active) return false;
  if (route === 'leadOwner') return hasPermission(user.role, 'leads:manage');
  if (route === 'bookingOwner') return hasPermission(user.role, 'bookings:manage');
  const type = route === 'recordingOwner' ? 'RECORDING' : route === 'publishingOwner' ? 'PUBLISHING' : 'EDITING';
  return canWorkOnTask(user, { type, assignedToId: user.id });
}

export function routeForTask(type: string): OperationsRoute {
  if (type === 'PREPARATION' || type === 'RECORDING') return 'recordingOwner';
  if (type === 'PUBLISHING') return 'publishingOwner';
  return 'postOwner';
}

/** Validate explicit choices both at save time and when activating a new item.
 * A disabled/reassigned employee leaves the item unassigned for the exception queue.
 */
export async function resolveOperationsOwners(db: Db, routing: OperationsRouting) {
  const ids = [...new Set(OPERATIONS_ROUTES.map((key) => routing[key]).filter((id): id is string => Boolean(id)))];
  const staff = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true, active: true } }) : [];
  return Object.fromEntries(OPERATIONS_ROUTES.map((key) => {
    const person = staff.find((u) => u.id === routing[key]);
    return [key, person && canOwnRoute(person, key) ? person.id : null];
  })) as Record<OperationsRoute, string | null>;
}

export async function validateOperationsOwners(db: Db, routing: OperationsRouting) {
  const resolved = await resolveOperationsOwners(db, routing);
  if (OPERATIONS_ROUTES.some((key) => routing[key] && resolved[key] !== routing[key])) throw new RuleError('rule.routingOwnerInvalid');
}

export async function configuredBookingOwner(db: Db): Promise<string | null> {
  return (await resolveOperationsOwners(db, await getOperationsRouting(db))).bookingOwner;
}

/** Count the internal first-contact SLA only within configured studio working hours. */
export function firstContactDue(now: Date, minutes: number, hours: WorkingHours): Date {
  let remaining = minutes * 60_000;
  let day = utcToZoned(now).date;
  for (let i = 0; i < 366; i++, day = addDays(day, 1)) {
    const override = Object.prototype.hasOwnProperty.call(hours.exceptions, day) ? hours.exceptions[day] : undefined;
    const shift = override !== undefined ? override : hours.days[String(isoWeekday(day)) as keyof WorkingHours['days']];
    if (!shift) continue;
    const open = zonedTimeToUtc(day, shift.open, hours.timeZone).getTime();
    const close = zonedTimeToUtc(day, shift.close, hours.timeZone).getTime();
    const start = Math.max(now.getTime(), open);
    if (start >= close) continue;
    if (remaining <= close - start) return new Date(start + remaining);
    remaining -= close - start;
  }
  // If the owner disabled every day, surface an internal deadline rather than
  // leaving leads without any next contact date.
  return new Date(now.getTime() + minutes * 60_000);
}

export async function newLeadRouting(db: Db, now = new Date()) {
  const [routing, hours] = await Promise.all([getOperationsRouting(db), getWorkingHours(db)]);
  const owners = await resolveOperationsOwners(db, routing);
  return { assignedToId: owners.leadOwner, nextContactAt: firstContactDue(now, routing.followupMinutes, hours) };
}

const ACTIVE_BOOKINGS = ['REQUESTED', 'CONTACTED', 'PENDING_PAYMENT', 'CONFIRMED'] as const;
const OPEN_LEADS = ['NEW', 'CONTACTED', 'TOUR_SCHEDULED', 'OFFER_SENT'] as const;
const MANAGERS = ['OWNER', 'ADMIN', 'MANAGER'] as const;

export function bookingAttentionWhere(key: 'email_missing' | 'owner_missing', now = new Date()): Prisma.BookingWhereInput {
  const base = { status: { in: [...ACTIVE_BOOKINGS] }, startAt: { gte: now } };
  return key === 'email_missing'
    ? { ...base, client: { OR: [{ email: null }, { email: '' }] } }
    : { ...base, OR: [{ assignedToId: null }, { assignedTo: { is: { OR: [{ active: false }, { role: { notIn: [...MANAGERS] } }] } } }] };
}

export function leadAttentionWhere(key: 'overdue' | 'no_deadline' | 'owner_missing', now = new Date()): Prisma.LeadWhereInput {
  const base = { status: { in: [...OPEN_LEADS] } };
  if (key === 'overdue') return { ...base, nextContactAt: { lte: now } };
  if (key === 'no_deadline') return { ...base, nextContactAt: null };
  return { ...base, OR: [{ assignedToId: null }, { assignedTo: { is: { OR: [{ active: false }, { role: { notIn: [...MANAGERS] } }] } } }] };
}

export function taskAttentionWhere(): Prisma.ProductionTaskWhereInput {
  return {
    status: { not: 'DONE' },
    booking: { status: { notIn: ['CANCELLED', 'NO_SHOW'] } },
    OR: [
      { assignedToId: null },
      { assignedTo: { is: { active: false } } },
      { type: { in: ['PREPARATION', 'RECORDING'] }, assignedTo: { is: { role: { notIn: [...MANAGERS, 'OPERATOR'] } } } },
      { type: { in: ['EDITING', 'THUMBNAIL', 'SHORTS', 'REVIEW', 'DELIVERY'] }, assignedTo: { is: { role: { notIn: [...MANAGERS, 'EDITOR'] } } } },
      { type: 'PUBLISHING', assignedTo: { is: { role: { notIn: [...MANAGERS] } } } },
    ],
  };
}
