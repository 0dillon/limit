import { NextRequest } from 'next/server';
import {
  getProviderReadiness,
  isE164,
  placeBimpeCall,
  placeTwilioCall,
  placeVapiCall
} from '@/lib/call-providers';
import { createServerSupabase } from '@/lib/supabase/server';
import { DEFAULT_OPENING_TEMPLATE } from '@/types/location';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      phoneNumber?: string;
      zoneId?: string | null;
      place?: string;
      address?: string;
      distanceMeters?: number;
      reason?: string;
      openingLine?: string;
      provider?: 'auto' | 'vapi' | 'bimpe' | 'twilio';
    };

    const supabase = await createServerSupabase();
    const {
      data: { user }
    } = await supabase.auth.getUser();

    let profilePhone = '';
    let profileTemplate = '';
    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('phone_number, opening_template')
        .eq('id', user.id)
        .single();
      profilePhone = profile?.phone_number || '';
      profileTemplate = profile?.opening_template || '';
    }

    const readiness = getProviderReadiness();
    const phoneNumber = (body.phoneNumber || profilePhone || readiness.defaultPhone || '').trim();
    if (!isE164(phoneNumber)) {
      return Response.json(
        { error: 'Add your phone number in Profile first so Limit can ring you.' },
        { status: 400 }
      );
    }

    const place = (body.place || 'that banned spot').trim();
    const distanceMeters = Number.isFinite(body.distanceMeters) ? Number(body.distanceMeters) : 50;
    const template = profileTemplate || DEFAULT_OPENING_TEMPLATE;
    const openingLine = body.openingLine?.trim() || template.replaceAll('{place}', place);

    const requested = body.provider || 'auto';
    let selected: 'vapi' | 'bimpe' | 'twilio' | null = null;

    if (requested === 'vapi') {
      selected = 'vapi';
    } else if (requested === 'bimpe') {
      selected = 'bimpe';
    } else if (requested === 'twilio') {
      selected = 'twilio';
    } else if (readiness.vapi) {
      selected = 'vapi';
    } else if (readiness.bimpe) {
      selected = 'bimpe';
    } else if (readiness.twilio) {
      selected = 'twilio';
    }

    if (!selected) {
      return Response.json(
        { error: 'Phone calling is currently offline. Continuing in-app call instead.' },
        { status: 503 }
      );
    }

    const payload = {
      phoneNumber,
      place,
      address: body.address,
      distanceMeters,
      reason: body.reason,
      openingLine
    };

    const result =
      selected === 'vapi'
        ? await placeVapiCall(payload)
        : selected === 'bimpe'
          ? await placeBimpeCall(payload)
          : await placeTwilioCall(payload);

    if (user) {
      await supabase.from('call_logs').insert({
        user_id: user.id,
        zone_id: body.zoneId || null,
        zone_name: place,
        distance_meters: Math.round(distanceMeters),
        channel: selected,
        status: 'initiated',
        opening_line: openingLine,
        provider_call_id: result.providerCallId
      });
    }

    return Response.json({
      ok: true,
      provider: selected,
      providerCallId: result.providerCallId,
      openingLine
    });
  } catch (error) {
    console.error('Outbound call trigger failed:', error);
    return Response.json(
      { error: 'Could not reach your phone just now. Continuing in-app call.' },
      { status: 502 }
    );
  }
}
