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
    .from('banned_zones')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ zones: data ?? [] });
}

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as {
    name?: string;
    address?: string;
    lat?: number;
    lng?: number;
    radius_meters?: number;
    reason?: string;
    custom_opening_line?: string;
    rule_type?: 'place' | 'category';
    rule_query?: string;
    matched_places?: unknown[];
  };

  const name = String(body.name || '').trim().slice(0, 120);
  if (!name || typeof body.lat !== 'number' || typeof body.lng !== 'number') {
    return Response.json({ error: 'Place name and coordinates are required.' }, { status: 400 });
  }

  const radius = Math.min(5000, Math.max(25, Math.round(Number(body.radius_meters || 200))));
  const ruleType = body.rule_type === 'category' ? 'category' : 'place';

  const { data, error } = await supabase
    .from('banned_zones')
    .insert({
      user_id: user.id,
      name,
      address: body.address ? String(body.address).trim().slice(0, 240) : null,
      lat: body.lat,
      lng: body.lng,
      radius_meters: radius,
      reason: body.reason ? String(body.reason).trim().slice(0, 300) : null,
      custom_opening_line: body.custom_opening_line
        ? String(body.custom_opening_line).trim().slice(0, 300)
        : null,
      rule_type: ruleType,
      rule_query: body.rule_query ? String(body.rule_query).trim().slice(0, 120) : null,
      matched_places: Array.isArray(body.matched_places) ? body.matched_places : [],
      active: true
    })
    .select('*')
    .single();

  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ zone: data }, { status: 201 });
}
