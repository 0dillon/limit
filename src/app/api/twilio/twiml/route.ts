import { NextRequest } from 'next/server';
import { getCallContextById, updateCallContextHistory } from '@/lib/call-context-store';
import { getPublicBaseUrl } from '@/lib/call-providers';
import { buildLimitSystemPrompt } from '@/lib/prompt';
import { escapeXml, signTwilioToken, verifyTwilioToken } from '@/lib/twilio-sign';

export const runtime = 'nodejs';

async function generateGuardReply(
  place: string,
  distanceMeters: number,
  reason: string | undefined,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<string> {
  const userText = history.at(-1)?.content || '';
  const fallback = `Abeg leave story, you banned ${place} yourself. Turn around right now and protect your goals.`;
  const apiKey = process.env.VOICE_LLM_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) return fallback;

  const isGemini = !process.env.VOICE_LLM_API_KEY && Boolean(process.env.GEMINI_API_KEY);
  const baseUrl = (
    process.env.VOICE_LLM_BASE_URL ||
    (isGemini
      ? 'https://generativelanguage.googleapis.com/v1beta/openai'
      : 'https://api.deepseek.com')
  ).replace(/\/$/, '');
  const model = process.env.VOICE_LLM_MODEL || (isGemini ? 'gemini-3.1-flash-lite' : 'deepseek-chat');

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: 140,
        messages: [
          { role: 'system', content: buildLimitSystemPrompt(place, distanceMeters, reason) },
          ...history.slice(-10)
        ]
      })
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = json.choices?.[0]?.message?.content?.trim();
    return reply || fallback || userText;
  } catch {
    return fallback;
  }
}

export async function POST(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const ref = searchParams.get('ref') || '';
  const sig = searchParams.get('sig') || '';

  if (!verifyTwilioToken(ref, sig)) {
    return new Response('<Response><Say>Unauthorized</Say></Response>', {
      status: 401,
      headers: { 'Content-Type': 'text/xml' }
    });
  }

  const ctx = await getCallContextById(ref);
  if (!ctx) {
    return new Response('<Response><Say>Call context expired.</Say></Response>', {
      headers: { 'Content-Type': 'text/xml' }
    });
  }

  let speechResult = '';
  try {
    const form = await request.formData();
    speechResult = String(form.get('SpeechResult') || '').trim();
  } catch {
    speechResult = '';
  }

  let lineToSpeak = ctx.openingLine;
  let turnIndex = 0;

  if (speechResult) {
    const history = [...(ctx.history || [{ role: 'assistant' as const, content: ctx.openingLine }]), { role: 'user' as const, content: speechResult }];
    const reply = await generateGuardReply(ctx.place, ctx.distanceMeters, ctx.reason, history);
    const updatedHistory = [...history, { role: 'assistant' as const, content: reply }];
    await updateCallContextHistory(ctx.id, updatedHistory);
    lineToSpeak = reply;
    turnIndex = updatedHistory.length - 1;
  }

  const publicUrl = getPublicBaseUrl();
  const useSahara = Boolean(process.env.SAHARA_API_KEY && publicUrl.startsWith('https://'));
  const nextAction = `${publicUrl}/api/twilio/twiml?ref=${encodeURIComponent(ctx.id)}&sig=${sig}`;

  let voiceNode = `<Say voice="alice">${escapeXml(lineToSpeak)}</Say>`;
  if (useSahara) {
    const audioPayload = `${ctx.id}|${turnIndex}`;
    const audioSig = signTwilioToken(audioPayload);
    const audioUrl = `${publicUrl}/api/twilio/audio?ref=${encodeURIComponent(ctx.id)}&turn=${turnIndex}&sig=${audioSig}`;
    voiceNode = `<Play>${escapeXml(audioUrl)}</Play>`;
  }

  const twiml = [
    '<Response>',
    `<Gather input="speech" speechTimeout="auto" action="${escapeXml(nextAction)}" method="POST">`,
    voiceNode,
    '</Gather>',
    '<Say voice="alice">I did not hear anything. Turn around and walk away.</Say>',
    '</Response>'
  ].join('');

  return new Response(twiml, {
    headers: { 'Content-Type': 'text/xml', 'Cache-Control': 'no-store' }
  });
}
