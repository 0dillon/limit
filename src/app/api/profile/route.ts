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
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ profile: data });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as Record<string, unknown>;
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (typeof body.full_name === 'string') update.full_name = body.full_name.trim().slice(0, 80);
  if (typeof body.phone_number === 'string') {
    const clean = body.phone_number.replace(/\s+/g, '').trim();
    if (clean && !/^\+[1-9]\d{7,14}$/.test(clean)) {
      return Response.json(
        { error: 'Enter a valid phone number with country code (e.g. +2348012345678).' },
        { status: 400 }
      );
    }
    update.phone_number = clean;
  }
  if (typeof body.voice_accent === 'string') update.voice_accent = body.voice_accent.trim().slice(0, 40);
  if (body.voice_gender === 'female' || body.voice_gender === 'male') {
    update.voice_gender = body.voice_gender;
  }
  if (typeof body.opening_template === 'string') {
    update.opening_template = body.opening_template.trim().slice(0, 300);
  }
  if (typeof body.cooldown_minutes === 'number') {
    update.cooldown_minutes = Math.min(1440, Math.max(1, Math.round(body.cooldown_minutes)));
  }
  if (typeof body.warning_buffer_meters === 'number') {
    update.warning_buffer_meters = Math.min(2000, Math.max(0, Math.round(body.warning_buffer_meters)));
  }
  if (typeof body.strict_mode === 'boolean') update.strict_mode = body.strict_mode;
  if (typeof body.onboarding_completed === 'boolean') {
    update.onboarding_completed = body.onboarding_completed;
  }
  if (typeof body.buddy_name === 'string') {
    update.buddy_name = body.buddy_name.trim().slice(0, 80);
  }
  if (typeof body.buddy_phone === 'string') {
    const cleanBuddy = body.buddy_phone.replace(/\s+/g, '').trim();
    if (cleanBuddy && !/^\+[1-9]\d{7,14}$/.test(cleanBuddy)) {
      return Response.json(
        { error: 'Enter a valid buddy phone number with country code (e.g. +2348012345678).' },
        { status: 400 }
      );
    }
    update.buddy_phone = cleanBuddy;
  }
  if (typeof body.alert_buddy_on_relapse === 'boolean') {
    update.alert_buddy_on_relapse = body.alert_buddy_on_relapse;
  }
  if (typeof body.avg_spend_naira === 'number') {
    update.avg_spend_naira = Math.min(1_000_000, Math.max(0, Math.round(body.avg_spend_naira)));
  }

  const { data, error } = await supabase
    .from('profiles')
    .update(update)
    .eq('id', user.id)
    .select('*')
    .single();

  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ profile: data });
}
