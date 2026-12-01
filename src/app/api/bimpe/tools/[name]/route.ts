import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getLatestCallContext } from '@/lib/call-context-store';

export const runtime = 'nodejs';

function isAuthorized(request: NextRequest): boolean {
  const secret = process.env.BIMPE_TOOL_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Bimpe custom API tool endpoint.
 * Configure `get_call_context` and `record_call_outcome` in Bimpe pointing here.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { name } = await params;
  const args = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  if (name === 'get_call_context') {
    const context = await getLatestCallContext();
    if (!context) {
      return NextResponse.json({
        place: 'a banned fast food spot',
        distance_meters: 50,
        opening_line:
          'olodoooooo, shey poor man pikin sef dey go that fast food spot . big back oshi',
        instruction: 'Lead immediately with opening_line, then roast them into turning around.'
      });
    }

    return NextResponse.json({
      place: context.place,
      address: context.address || '',
      distance_meters: context.distanceMeters,
      reason: context.reason || '',
      opening_line: context.openingLine,
      instruction: `Lead immediately with exact line: "${context.openingLine}". Then keep talking in playful Nigerian English / Pidgin to persuade them to leave ${context.place}.`
    });
  }

  if (name === 'record_call_outcome') {
    return NextResponse.json({
      recorded: true,
      outcome: typeof args.outcome === 'string' ? args.outcome : 'completed'
    });
  }

  return NextResponse.json({ error: `Unknown tool: ${name}` }, { status: 404 });
}
