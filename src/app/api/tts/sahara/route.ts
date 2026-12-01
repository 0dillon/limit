import { timingSafeEqual } from 'node:crypto';
import { NextRequest } from 'next/server';
import { generateSaharaWav } from '@/lib/sahara';
import { wavToPcm } from '@/lib/wav';

export const runtime = 'nodejs';

const ALLOWED_RATES = new Set([8000, 16000, 22050, 24000, 44100]);
const pcmCache = new Map<string, Buffer>();
const PCM_CACHE_LIMIT = 200;

function isAuthorized(request: NextRequest): boolean {
  const secret = process.env.VAPI_WEBHOOK_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get('x-vapi-secret') || '');
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Vapi custom-voice webhook: synthesizes Sahara WAV and streams raw 16-bit mono PCM.
 */
export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!process.env.SAHARA_API_KEY) {
    return Response.json({ error: 'SAHARA_API_KEY is not configured' }, { status: 503 });
  }

  try {
    const { message } = (await request.json()) as {
      message?: { type?: string; text?: string; sampleRate?: number };
    };
    const text = String(message?.text || '').trim();
    const sampleRate = Number(message?.sampleRate);

    if (message?.type !== 'voice-request' || !text || text.length > 4000 || !ALLOWED_RATES.has(sampleRate)) {
      return Response.json({ error: 'Invalid voice request' }, { status: 400 });
    }

    const cacheKey = `${sampleRate}|${text}`;
    const hit = pcmCache.get(cacheKey);
    if (hit) {
      return new Response(new Uint8Array(hit), {
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }
      });
    }

    const wav = await generateSaharaWav(text);
    const pcm = wavToPcm(wav, sampleRate);

    if (pcmCache.size >= PCM_CACHE_LIMIT) {
      const oldest = pcmCache.keys().next().value;
      if (oldest) pcmCache.delete(oldest);
    }
    pcmCache.set(cacheKey, pcm);

    return new Response(new Uint8Array(pcm), {
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }
    });
  } catch (error) {
    console.error('Sahara Vapi TTS failed:', error);
    return Response.json({ error: 'Speech is temporarily unavailable' }, { status: 502 });
  }
}
