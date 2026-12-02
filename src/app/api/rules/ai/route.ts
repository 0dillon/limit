import { NextRequest } from 'next/server';
import {
  parseRuleWithAI,
  resolveCityHint,
  resolveMatchingPlaces
} from '@/lib/ai-rule-blocker';
import { formatDistance, haversineMeters } from '@/lib/geo';
import { createServerSupabase } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as {
    action?: 'create' | 'refresh';
    zoneId?: string;
    prompt?: string;
    lat?: number;
    lng?: number;
    radiusMeters?: number;
    reason?: string;
  };

  const centerLat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : 6.4281;
  const centerLng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? body.lng : 3.4219;

  const cityHint = await resolveCityHint({ lat: centerLat, lng: centerLng });

  if (body.action === 'refresh' && body.zoneId) {
    const { data: existing, error: fetchError } = await supabase
      .from('banned_zones')
      .select('*')
      .eq('id', body.zoneId)
      .eq('user_id', user.id)
      .single();

    if (fetchError || !existing) {
      return Response.json({ error: 'Rule not found.' }, { status: 404 });
    }

    const parsed = await parseRuleWithAI(existing.rule_query || existing.name, cityHint);
    const matches = await resolveMatchingPlaces(parsed, { lat: centerLat, lng: centerLng }, 20);
    const primary = matches[0] ?? { lat: existing.lat, lng: existing.lng };

    const { data: updated, error: updateError } = await supabase
      .from('banned_zones')
      .update({
        matched_places: matches,
        lat: primary.lat,
        lng: primary.lng
      })
      .eq('id', body.zoneId)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (updateError) return Response.json({ error: updateError.message }, { status: 400 });
    return Response.json({ zone: updated, matchedCount: matches.length });
  }

  const prompt = String(body.prompt || '').trim();
  if (!prompt) {
    return Response.json({ error: 'Tell Limit what you want to block first.' }, { status: 400 });
  }

  const parsed = await parseRuleWithAI(prompt, cityHint);
  // Fetch up to 20 closest matches even for single places, so [0] is guaranteed to be nearest!
  const matches = await resolveMatchingPlaces(parsed, { lat: centerLat, lng: centerLng }, 20);
  const closest = matches[0];

  if (parsed.ruleType === 'place' && !closest) {
    return Response.json(
      {
        error: `Could not find "${parsed.name}" near your location. Try adding the street or area name, or tap the place on the map.`
      },
      { status: 404 }
    );
  }

  const radius =
    typeof body.radiusMeters === 'number' && Number.isFinite(body.radiusMeters)
      ? Math.min(5000, Math.max(25, Math.round(body.radiusMeters)))
      : parsed.radiusMeters;
  const finalReason = body.reason?.trim() || parsed.reason || null;

  const closestDistance = closest
    ? formatDistance(haversineMeters({ lat: centerLat, lng: centerLng }, closest))
    : null;

  const { data: zone, error: insertError } = await supabase
    .from('banned_zones')
    .insert({
      user_id: user.id,
      name: parsed.ruleType === 'place' ? closest?.name || parsed.name : parsed.name,
      address:
        parsed.ruleType === 'category'
          ? matches.length > 0
            ? `Watches ${matches.length} nearby places`
            : 'Category rule (tap Scan nearby when near spots)'
          : closest?.address || (closestDistance ? `${closestDistance} away` : null),
      lat: closest?.lat ?? centerLat,
      lng: closest?.lng ?? centerLng,
      radius_meters: radius,
      reason: finalReason,
      rule_type: parsed.ruleType,
      rule_query: parsed.ruleQuery,
      matched_places: parsed.ruleType === 'category' ? matches : [],
      active: true
    })
    .select('*')
    .single();

  if (insertError) return Response.json({ error: insertError.message }, { status: 400 });
  return Response.json(
    {
      zone,
      ruleType: parsed.ruleType,
      matchedCount: matches.length,
      closestDistance
    },
    { status: 201 }
  );
}
