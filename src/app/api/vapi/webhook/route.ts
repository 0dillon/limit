import { timingSafeEqual } from 'node:crypto';
import { NextRequest } from 'next/server';

export const runtime = 'nodejs';

function isAuthorized(request: NextRequest): boolean {
  const secret = process.env.VAPI_WEBHOOK_SECRET;
  if (!secret) return true;
  const given = Buffer.from(request.headers.get('x-vapi-secret') || '');
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const payload = (await request.json().catch(() => ({}))) as { message?: { type?: string } };
  return Response.json({ ok: true, type: payload.message?.type || 'event' });
}
