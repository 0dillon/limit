import { NextRequest } from 'next/server';
import { getCallContextById } from '@/lib/call-context-store';
import { generateSaharaWav } from '@/lib/sahara';
import { verifyTwilioToken } from '@/lib/twilio-sign';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const ref = searchParams.get('ref') || '';
  const turnRaw = searchParams.get('turn') || '0';
  const sig = searchParams.get('sig') || '';

  if (!verifyTwilioToken(`${ref}|${turnRaw}`, sig)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const ctx = await getCallContextById(ref);
  if (!ctx) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  const turnIndex = Number(turnRaw);
  const text =
    (Number.isInteger(turnIndex) && ctx.history?.[turnIndex]?.content) || ctx.openingLine;

  try {
    const wav = await generateSaharaWav(text, {
      accent: ctx.voiceAccent,
      gender: ctx.voiceGender
    });
    return new Response(new Uint8Array(wav), {
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store'
      }
    });
  } catch {
    return Response.json({ error: 'Audio unavailable' }, { status: 502 });
  }
}
