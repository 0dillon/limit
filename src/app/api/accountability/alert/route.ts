import { NextRequest } from 'next/server';
import { isE164, sendBuddyAlertSms } from '@/lib/call-providers';
import { createServerSupabase } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as {
    outcome?: 'walked_away' | 'ignored' | 'relapse';
    zoneId?: string | null;
    place?: string;
    reason?: string;
    distanceMeters?: number;
    logId?: string | null;
    strikeLevel?: number;
    note?: string;
  };

  const outcome = body.outcome;
  if (outcome !== 'walked_away' && outcome !== 'ignored' && outcome !== 'relapse') {
    return Response.json({ error: 'Invalid accountability outcome.' }, { status: 400 });
  }

  const place = (body.place || 'a banned spot').trim().slice(0, 120);
  const distanceMeters = Math.max(0, Math.round(Number(body.distanceMeters || 0)));
  const strikeLevel = Math.max(1, Math.min(5, Math.round(Number(body.strikeLevel || 1))));

  const { data: profile, error: profError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (profError || !profile) {
    return Response.json({ error: 'Profile not found.' }, { status: 404 });
  }

  let updatedProfile = profile;
  let smsSent = false;
  let smsError: string | null = null;
  let whatsappUrl: string | null = null;

  if (outcome === 'walked_away') {
    const { data: nextProf } = await supabase
      .from('profiles')
      .update({
        clean_escapes: (profile.clean_escapes ?? 0) + 1,
        current_streak: (profile.current_streak ?? 0) + 1,
        updated_at: new Date().toISOString()
      })
      .eq('id', user.id)
      .select('*')
      .single();
    if (nextProf) updatedProfile = nextProf;
  }

  const userName = profile.full_name?.trim() || 'Your accountability partner';
  const alertMessage = `LIMIT ALERT: ${userName} stayed inside ${place} (${distanceMeters}m away)${
    body.reason ? ` even after banning it for "${body.reason}"` : ''
  }. Check in on them now.`;

  if (outcome === 'relapse') {
    if (profile.alert_buddy_on_relapse && isE164(profile.buddy_phone || '')) {
      whatsappUrl = `https://wa.me/${profile.buddy_phone.replace(/\D/g, '')}?text=${encodeURIComponent(alertMessage)}`;
      const sms = await sendBuddyAlertSms(profile.buddy_phone, alertMessage);
      smsSent = sms.sent;
      smsError = sms.error || null;
    }

    const { data: nextProf } = await supabase
      .from('profiles')
      .update({
        relapses: (profile.relapses ?? 0) + 1,
        current_streak: 0,
        updated_at: new Date().toISOString()
      })
      .eq('id', user.id)
      .select('*')
      .single();
    if (nextProf) updatedProfile = nextProf;
  }

  const finalOutcome = outcome === 'relapse' && smsSent ? 'buddy_alerted' : outcome;
  const noteText =
    body.note?.trim() ||
    (outcome === 'walked_away'
      ? `Left ${place} cleanly (${distanceMeters}m away)`
      : outcome === 'relapse'
        ? smsSent
          ? `Entered ${place} despite call — SMS sent to ${profile.buddy_name || profile.buddy_phone}`
          : `Stayed inside ${place} (${distanceMeters}m away)`
        : `Ignored strike ${strikeLevel} call at ${place}`);

  if (body.logId) {
    await supabase
      .from('call_logs')
      .update({
        outcome: finalOutcome,
        strike_level: strikeLevel,
        buddy_alerted: smsSent,
        note: noteText
      })
      .eq('id', body.logId)
      .eq('user_id', user.id);
  } else {
    await supabase.from('call_logs').insert({
      user_id: user.id,
      zone_id: body.zoneId || null,
      zone_name: place,
      distance_meters: distanceMeters,
      channel: 'browser',
      status: outcome === 'ignored' ? 'declined' : 'completed',
      outcome: finalOutcome,
      strike_level: strikeLevel,
      buddy_alerted: smsSent,
      opening_line: noteText,
      note: noteText
    });
  }

  return Response.json({
    ok: true,
    outcome: finalOutcome,
    profile: updatedProfile,
    smsSent,
    smsError,
    whatsappUrl
  });
}
