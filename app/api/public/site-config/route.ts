import { NextResponse } from 'next/server';
import { getSiteRuntimeConfig } from '@/lib/marketing/tracking-store';

export const dynamic = 'force-dynamic';

// Read by middleware.ts (Edge, no database): published landing pages and the
// CSP hosts of the pixels / snippets configured in the CRM. Public data only.
export async function GET() {
  try {
    return NextResponse.json(await getSiteRuntimeConfig(), { headers: { 'Cache-Control': 'public, max-age=15' } });
  } catch {
    return NextResponse.json({ landings: [], vendors: {}, cspHosts: [] }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
