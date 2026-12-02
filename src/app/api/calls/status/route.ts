import { NextRequest } from 'next/server';
import { getTwilioCallStatus } from '@/lib/call-providers';
import { createServerSupabase } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const sid = (new URL(request.url).searchParams.get('sid') || '').trim();
  if (!/^CA[a-f0-9]{16,}$/i.test(sid)) {
    return Response.json({ error: 'Valid Twilio call sid required' }, { status: 400 });
  }

  try {
    const info = await getTwilioCallStatus(sid);
    return Response.json({ ok: true, ...info });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Status unavailable' },
      { status: 502 }
    );
  }
}
