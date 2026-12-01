import { NextRequest } from 'next/server';

export const runtime = 'nodejs';

const MAX_BYTES = 1_500_000;
const SAHARA_STT_URL = 'https://infer.voice.intron.io/file/v1/upload/sync';
const GROQ_STT_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_MODEL = 'whisper-large-v3';
const GROQ_PROMPT = 'Olodo, shey, pikin, dey, go, big back, oshi, Chicken Republic, Kilimanjaro, KFC, suya, shawarma, no vex.';
const STT_TIMEOUT_MS = 20_000;

function extensionFor(mime: string): string {
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('wav')) return 'wav';
  return 'webm';
}

async function viaGroq(key: string, audio: Buffer, mime: string): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `utterance.${extensionFor(mime)}`);
  form.append('model', GROQ_MODEL);
  form.append('language', 'en');
  form.append('temperature', '0');
  form.append('prompt', GROQ_PROMPT);
  form.append('response_format', 'json');

  const response = await fetch(GROQ_STT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(STT_TIMEOUT_MS),
    cache: 'no-store'
  });

  if (!response.ok) throw new Error(`Groq STT ${response.status}`);
  const data = (await response.json()) as { text?: string };
  return String(data.text || '').trim();
}

async function viaSahara(key: string, audio: Buffer, mime: string): Promise<string> {
  const name = `utterance.${extensionFor(mime)}`;
  const form = new FormData();
  form.append('audio_file_name', name);
  form.append('audio_file_blob', new Blob([new Uint8Array(audio)], { type: mime }), name);
  form.append('use_language_asr_input', 'en');
  form.append('use_disable_llm_corrections', 'TRUE');

  const response = await fetch(SAHARA_STT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(STT_TIMEOUT_MS),
    cache: 'no-store'
  });

  if (!response.ok) throw new Error(`Sahara STT ${response.status}`);
  const data = (await response.json()) as { data?: { audio_transcript?: string } };
  return String(data.data?.audio_transcript || '').trim();
}

async function viaGemini(key: string, audio: Buffer, mime: string): Promise<string> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: 'Transcribe the spoken audio accurately in plain text only (Nigerian English / Pidgin). Output only the spoken words.'
              },
              {
                inlineData: {
                  mimeType: mime,
                  data: audio.toString('base64')
                }
              }
            ]
          }
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 200 }
      }),
      signal: AbortSignal.timeout(STT_TIMEOUT_MS),
      cache: 'no-store'
    }
  );

  if (!response.ok) throw new Error(`Gemini STT ${response.status}`);
  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return String(data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
}

export async function POST(request: NextRequest) {
  const groqKey = process.env.GROQ_API_KEY;
  const saharaKey = process.env.SAHARA_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!groqKey && !saharaKey && !geminiKey) {
    return Response.json(
      { error: 'STT is not configured (set GROQ_API_KEY, SAHARA_API_KEY, or GEMINI_API_KEY)' },
      { status: 503 }
    );
  }

  const mime = (request.headers.get('content-type') || 'audio/webm').split(';')[0];
  const audio = Buffer.from(await request.arrayBuffer());
  if (!audio.length || audio.length > MAX_BYTES) {
    return Response.json({ error: 'Invalid audio payload' }, { status: 400 });
  }

  try {
    const text = groqKey
      ? await viaGroq(groqKey, audio, mime)
      : saharaKey
        ? await viaSahara(saharaKey, audio, mime)
        : await viaGemini(geminiKey as string, audio, mime);
    const provider = groqKey ? 'groq' : saharaKey ? 'sahara' : 'gemini';
    if (!text) {
      return Response.json({ error: 'Could not catch that. Please say it again.' }, { status: 422 });
    }
    return Response.json({ text, provider });
  } catch (error) {
    console.error('STT failed:', error);
    return Response.json({ error: 'Speech recognition unavailable. You can type instead.' }, { status: 502 });
  }
}
