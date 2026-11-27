import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { attributionPayloadSchema } from '@/lib/analytics/attribution';
import { recordRequestAttribution } from '@/lib/analytics/server/attribution-store';
import { PublicRequestError } from '@/lib/bookings/shared';
import { prisma } from '@/lib/db';
import { createLandingLead, landingLeadSchema } from '@/lib/landing/leads';
import { log, requestIdOf } from '@/lib/log';
import { scheduleOutboxProcessing } from '@/lib/outbox/schedule';
import { guardPublicPost, publicError } from '@/lib/public/guard';

export const dynamic = 'force-dynamic';

// Request from a landing-page form. Saved to PostgreSQL before success is
// returned; the admin email and ad conversions run afterwards from the outbox.
export async function POST(request: NextRequest) {
  const guard = await guardPublicPost(request, 'lead');
  if ('response' in guard) return guard.response;
  const { body, lang } = guard;
  const parsed = landingLeadSchema.safeParse(body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? '')))].filter(Boolean);
    return publicError(fields.includes('phone') ? 'INVALID_PHONE' : 'VALIDATION', lang, { fields });
  }
  const landing = await prisma.landingPage.findUnique({ where: { slug: parsed.data.slug }, select: { slug: true, title: true, isPublished: true } });
  if (!landing?.isPublished) return publicError('VALIDATION', lang, { fields: ['slug'] });
  try {
    const result = await createLandingLead(prisma, parsed.data, landing);
    const attribution = attributionPayloadSchema.parse(body.attribution);
    const conversionJobs = result.created
      ? await recordRequestAttribution(prisma, { leadId: result.leadId }, attribution ? { ...attribution, landingSlug: landing.slug } : { landingSlug: landing.slug })
      : [];
    scheduleOutboxProcessing([...result.jobIds, ...conversionJobs]);
    return NextResponse.json({ ok: true, duplicate: !result.created }, { status: result.created ? 201 : 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof PublicRequestError) return publicError(error.code, lang);
    log.error('landing_lead.save_failed', { requestId: requestIdOf(request.headers), error });
    return publicError('SERVER', lang);
  }
}
