import 'server-only';
import { ipv4HttpsRequest } from '@/lib/ipv4-fetch';

const SAHARA_TTS_URL = 'https://infer.voice.intron.io/tts/v1/generate';
const GENERATE_TIMEOUT_MS = 12_000;
const DOWNLOAD_TIMEOUT_MS = 8_000;
const CACHE_LIMIT = 250;

const wavCache = new Map<string, Buffer>();

export type SaharaOptions = {
  accent?: string;
  gender?: 'female' | 'male';
};

async function synthesizeOnce(key: string, text: string, accent: string, gender: string): Promise<Buffer> {
  const generated = await ipv4HttpsRequest(SAHARA_TTS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text,
      voice_language: 'en',
      voice_accent: accent,
      voice_gender: gender,
      output_audio_format: 'wav'
    }),
    timeoutMs: GENERATE_TIMEOUT_MS
  });

  if (generated.status < 200 || generated.status >= 300) {
    throw new Error(`Sahara TTS failed (${generated.status})`);
  }

  const payload = JSON.parse(generated.body.toString('utf8')) as { data?: { audio_path?: string } };
  const rawPath = payload.data?.audio_path;
  if (!rawPath) throw new Error('Sahara did not return an audio path');

  const url = new URL(rawPath);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.endsWith('.amazonaws.com')) {
    throw new Error('Unexpected Sahara audio host');
  }
  url.protocol = 'https:';

  const audio = await ipv4HttpsRequest(url.toString(), {
    method: 'GET',
    timeoutMs: DOWNLOAD_TIMEOUT_MS
  });
  if (audio.status < 200 || audio.status >= 300) {
    throw new Error(`Sahara audio download failed (${audio.status})`);
  }

  return audio.body;
}

const ACCENT_MAP: Record<string, string> = {
  yoruba: 'yoruba',
  igbo: 'igbo',
  hausa: 'hausa',
  pidgin: 'pidgin',
  nigerian_pidgin: 'pidgin'
};

/**
 * Generates or retrieves cached WAV audio from Intron Sahara TTS.
 */
export async function generateSaharaWav(text: string, options: SaharaOptions = {}): Promise<Buffer> {
  const key = process.env.SAHARA_API_KEY;
  if (!key) throw new Error('SAHARA_API_KEY is not configured');

  const rawAccent = (options.accent || process.env.SAHARA_TTS_ACCENT || 'yoruba').trim().toLowerCase();
  const accent = ACCENT_MAP[rawAccent] || 'yoruba';
  const gender = (options.gender || process.env.SAHARA_TTS_GENDER || 'female').trim();
  const cacheKey = `${gender}|${accent}|${text}`;

  const cached = wavCache.get(cacheKey);
  if (cached) return cached;

  let wav: Buffer | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      wav = await synthesizeOnce(key, text, accent, gender);
      break;
    } catch (err) {
      lastError = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  if (!wav) {
    throw lastError instanceof Error ? lastError : new Error('Sahara TTS unavailable');
  }

  if (wavCache.size >= CACHE_LIMIT) {
    const oldest = wavCache.keys().next().value;
    if (oldest) wavCache.delete(oldest);
  }
  wavCache.set(cacheKey, wav);
  return wav;
}
