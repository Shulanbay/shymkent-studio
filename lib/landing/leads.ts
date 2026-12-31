import 'server-only';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { newLeadRouting } from '@/lib/admin/operations-routing';
import { logActivity } from '@/lib/activity';
import type { IntegrationConfig } from '@/lib/integrations/config';
import { getEffectiveIntegrationConfig } from '@/lib/integrations/effective';
import { enqueueJobs } from '@/lib/outbox/jobs';
import { formatKzPhone, normalizeKzPhone } from '@/lib/phone';
import { PublicRequestError, isUniqueViolation, upsertClientByPhone } from '@/lib/bookings/shared';

// A request from a landing-page form → client (one per phone) + CRM lead.

const clean = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

export const landingLeadSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,59}$/),
  name: z.string().trim().min(2).max(100).transform((v) => clean(v).replace(/[\r\n\t]+/g, ' ')),
  phone: z.string().trim().min(5).max(32),
  email: z
    .union([z.literal(''), z.string().trim().toLowerCase().max(254).pipe(z.email())])
    .optional()
    .transform((v) => (v ? v : undefined)),
  comment: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v ? clean(v) : undefined)),
  agreePrivacy: z.literal(true),
  locale: z.enum(['ru', 'kk']).default('ru'),
  idempotencyKey: z.uuid(),
});
export type LandingLeadInput = z.infer<typeof landingLeadSchema>;

export interface CreatedLandingLead {
  leadId: string;
  created: boolean;
  jobIds: string[];
}

export function leadCreatedJobs(leadId: string, config: IntegrationConfig) {
  return config.email && config.adminEmail
    ? [{ type: 'lead.admin_email' as const, entityType: 'Lead' as const, entityId: leadId, idempotencyKey: `lead:${leadId}:admin_email` }]
    : [];
}

export async function createLandingLead(db: PrismaClient, input: LandingLeadInput, landing: { slug: string; title: string }): Promise<CreatedLandingLead> {
  const existing = await db.lead.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
  if (existing) return { leadId: existing.id, created: false, jobIds: [] };
  const normalizedPhone = normalizeKzPhone(input.phone);
  if (!normalizedPhone) throw new PublicRequestError('INVALID_PHONE');
  const config = await getEffectiveIntegrationConfig(db);
  try {
    return await db.$transaction(async (tx) => {
      const client = await upsertClientByPhone(tx, {
        name: input.name,
        normalizedPhone,
        phone: formatKzPhone(normalizedPhone),
        email: input.email,
        locale: input.locale === 'kk' ? 'KK' : 'RU',
        source: `landing:${landing.slug}`,
      });
      const lead = await tx.lead.create({
        data: {
          clientId: client.id,
          status: 'NEW',
          source: 'landing',
          contactMethod: 'form',
          title: landing.title.slice(0, 120),
          notes: input.comment ?? null,
          idempotencyKey: input.idempotencyKey,
          ...(await newLeadRouting(tx)),
        },
      });
      await logActivity(tx, { entityType: 'Lead', entityId: lead.id, action: 'lead.create', metadata: { source: 'landing', landing: landing.slug } });
      const jobIds = await enqueueJobs(tx, leadCreatedJobs(lead.id, config));
      return { leadId: lead.id, created: true, jobIds };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'idempotencyKey')) {
      const winner = await db.lead.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (winner) return { leadId: winner.id, created: false, jobIds: [] };
    }
    throw error;
  }
}
