import { NextRequest } from 'next/server';
import { createAdminSupabase, createServerSupabase } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      fullName?: string;
      email?: string;
      phoneNumber?: string;
      password?: string;
    };

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phoneNumber = String(body.phoneNumber || '').replace(/\s+/g, '').trim();
    const password = String(body.password || '');

    if (!fullName || !email || !password) {
      return Response.json({ error: 'Name, email, and password are required.' }, { status: 400 });
    }
    if (password.length < 6) {
      return Response.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
    }
    if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
      return Response.json(
        { error: 'Enter a valid mobile number with country code (e.g. +2348012345678).' },
        { status: 400 }
      );
    }

    const admin = createAdminSupabase();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        phone_number: phoneNumber
      }
    });

    if (createError || !created.user) {
      return Response.json(
        { error: createError?.message || 'Could not create account.' },
        { status: 400 }
      );
    }

    await admin.from('profiles').upsert({
      id: created.user.id,
      email,
      full_name: fullName,
      phone_number: phoneNumber
    });

    const supabase = await createServerSupabase();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      return Response.json({ error: signInError.message }, { status: 400 });
    }

    return Response.json({ ok: true, userId: created.user.id });
  } catch (error) {
    console.error('Signup failed:', error);
    return Response.json({ error: 'Could not create your account right now.' }, { status: 500 });
  }
}
