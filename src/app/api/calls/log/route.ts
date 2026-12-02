import { NextRequest } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function GET() {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await supabase
    .from('call_logs')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ logs: data ?? [] });
}

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as {
    zone_id?: string | null;
    zone_name?: string;
    distance_meters?: number;
    channel?: 'browser' | 'vapi' | 'bimpe';
    status?: 'ringing' | 'answered' | 'declined' | 'initiated' | 'failed' | 'completed';
    opening_line?: string;
    provider_call_id?: string;
    transcript?: unknown[];
    excuse?: string;
    note?: string;
    outcome?: 'pending' | 'walked_away' | 'ignored' | 'relapse' | 'buddy_alerted';
    strike_level?: number;
  };

  const { data, error } = await supabase
    .from('call_logs')
    .insert({
      user_id: user.id,
      zone_id: body.zone_id || null,
      zone_name: String(body.zone_name || 'Blocked Spot').slice(0, 120),
      distance_meters: Math.max(0, Math.round(Number(body.distance_meters || 0))),
      channel: body.channel || 'browser',
      status: body.status || 'answered',
      outcome: body.outcome || (body.status === 'declined' ? 'ignored' : 'pending'),
      strike_level: Math.max(1, Math.min(5, Math.round(Number(body.strike_level || 1)))),
      opening_line: String(body.opening_line || '').slice(0, 400),
      provider_call_id: body.provider_call_id || null,
      transcript: Array.isArray(body.transcript) ? body.transcript : [],
      excuse: body.excuse ? String(body.excuse).slice(0, 300) : null,
      note: body.note ? String(body.note).slice(0, 300) : null
    })
    .select('*')
    .single();

  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ log: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as {
    id?: string;
    status?: string;
    outcome?: string;
    buddy_alerted?: boolean;
    transcript?: unknown[];
    excuse?: string;
    note?: string;
  };
  if (!body.id) return Response.json({ error: 'Log id is required.' }, { status: 400 });

  const update: Record<string, unknown> = {};
  if (typeof body.status === 'string') update.status = body.status;
  if (typeof body.outcome === 'string') update.outcome = body.outcome;
  if (typeof body.buddy_alerted === 'boolean') update.buddy_alerted = body.buddy_alerted;
  if (Array.isArray(body.transcript)) update.transcript = body.transcript;
  if (typeof body.excuse === 'string') update.excuse = body.excuse.slice(0, 300);
  if (typeof body.note === 'string') update.note = body.note.slice(0, 300);

  const { data, error } = await supabase
    .from('call_logs')
    .update(update)
    .eq('id', body.id)
    .eq('user_id', user.id)
    .select('*')
    .single();

  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ log: data });
}
