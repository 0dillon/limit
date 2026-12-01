import { NextRequest } from 'next/server';
import { generateSaharaWav } from '@/lib/sahara';

export const runtime = 'nodejs';

const MAX_TEXT = 400;

export async function POST(request: NextRequest) {
  if (!process.env.SAHARA_API_KEY) {
    return Response.json({ error: 'SAHARA_API_KEY is not configured' }, { status: 503 });
  }

  try {
    const body = (await request.json()) as {
      text?: unknown;
      accent?: unknown;
      gender?: unknown;
    };
    const text = String(body.text || '').trim().slice(0, MAX_TEXT);
    if (!text) {
      return Response.json({ error: 'Nothing to say' }, { status: 400 });
    }

    const accent = typeof body.accent === 'string' && body.accent.trim() ? body.accent.trim() : undefined;
    const gender = body.gender === 'male' || body.gender === 'female' ? body.gender : undefined;

    const wav = await generateSaharaWav(text, { accent, gender });
    return new Response(new Uint8Array(wav), {
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store'
      }
    });
  } catch (error) {
    console.error('Voice TTS failed:', error);
    return Response.json({ error: 'Speech is temporarily unavailable' }, { status: 502 });
  }
}
