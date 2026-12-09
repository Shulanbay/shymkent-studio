import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { log } from '@/lib/log';
import { buildOfficeSnapshot, isAuthorizedOffice } from '@/lib/office-feed';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

// Read-only snapshot for Film Me AI Office (see lib/office-feed.ts).
// Without a valid `Authorization: Bearer $OFFICE_API_TOKEN` it answers 404, so
// the endpoint is invisible to scanners; with OFFICE_API_TOKEN unset it is off.
export async function GET(request: NextRequest) {
  if (!isAuthorizedOffice(request.headers.get('authorization'), process.env.OFFICE_API_TOKEN)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: noStore });
  }
  try {
    const snapshot = await buildOfficeSnapshot(prisma);
    return NextResponse.json(snapshot, { headers: noStore });
  } catch (error) {
    log.error('office.snapshot_failed', { error });
    return NextResponse.json({ error: 'Unavailable' }, { status: 503, headers: noStore });
  }
}
