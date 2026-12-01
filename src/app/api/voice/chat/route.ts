import { NextRequest } from 'next/server';
import { createChunker } from '@/lib/chunker';
import { buildLimitSystemPrompt } from '@/lib/prompt';

export const runtime = 'nodejs';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

const MAX_HISTORY = 24;
const MAX_CHARS = 1000;

function fallbackReply(place: string, userText: string): string {
  const lower = userText.toLowerCase();
  if (/(water|drink|friend|just passing|walking past|only looking)/.test(lower)) {
    return `Abeg leave story, na so everybody dey start before dem buy full combo for ${place}. Turn around sharp sharp before I call again.`;
  }
  if (/(hungry|starving|craving|small|one bite)/.test(lower)) {
    return `Go house go boil indomie or drink garri my guy, ${place} no be your mate. Protect your pocket and walk away.`;
  }
  if (/(okay|fine|leaving|turning|going home|sorry)/.test(lower)) {
    return `Better pikin, na so e suppose be. Keep walking away from ${place} and do not look back o.`;
  }
  return `No give me excuse joor, you literally banned ${place} yourself. U-turn right now and save your money.`;
}

function cleanMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is { role: 'user' | 'assistant'; content: string } => {
      return Boolean(m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string');
    })
    .slice(-MAX_HISTORY)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, MAX_CHARS)
    }));
}

export async function POST(request: NextRequest) {
  let messages: ChatMessage[] = [];
  let place = 'that banned spot';
  let distanceMeters = 50;
  let reason = '';

  try {
    const body = (await request.json()) as {
      messages?: unknown;
      place?: string;
      distanceMeters?: number;
      reason?: string;
    };
    messages = cleanMessages(body.messages);
    if (typeof body.place === 'string' && body.place.trim()) place = body.place.trim().slice(0, 120);
    if (typeof body.distanceMeters === 'number' && Number.isFinite(body.distanceMeters)) {
      distanceMeters = body.distanceMeters;
    }
    if (typeof body.reason === 'string') reason = body.reason.slice(0, 240);
  } catch {
    return Response.json({ error: 'Invalid request' }, { status: 400 });
  }

  const last = messages.at(-1);
  if (!last || last.role !== 'user') {
    return Response.json({ error: 'Say something first' }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const explicitKey = process.env.VOICE_LLM_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  const apiKey = explicitKey || geminiKey;
  const baseUrl = (
    process.env.VOICE_LLM_BASE_URL ||
    (!explicitKey && geminiKey
      ? 'https://generativelanguage.googleapis.com/v1beta/openai'
      : 'https://api.deepseek.com')
  ).replace(/\/$/, '');
  const model =
    process.env.VOICE_LLM_MODEL ||
    (!explicitKey && geminiKey ? 'gemini-3.1-flash-lite' : 'deepseek-chat');
  const systemPrompt = buildLimitSystemPrompt(place, distanceMeters, reason);

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          // Stream closed
        }
      };

      if (!apiKey) {
        const reply = fallbackReply(place, last.content);
        send({ type: 'say', text: reply });
        send({ type: 'done', text: reply, fallback: true });
        controller.close();
        return;
      }

      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model,
            stream: true,
            temperature: 0.7,
            max_tokens: 180,
            messages: [{ role: 'system', content: systemPrompt }, ...messages]
          }),
          signal: AbortSignal.timeout(30_000),
          cache: 'no-store'
        });

        if (!response.ok || !response.body) {
          throw new Error(`LLM error ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const chunker = createChunker(20);
        let pending = '';
        let fullText = '';

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          pending += decoder.decode(value, { stream: true });
          const lines = pending.split('\n');
          pending = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            try {
              const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta) {
                fullText += delta;
                for (const sentence of chunker.push(delta)) {
                  send({ type: 'say', text: sentence });
                }
              }
            } catch {
              // Ignore malformed partial SSE frames
            }
          }
        }

        for (const tail of chunker.flush()) {
          send({ type: 'say', text: tail });
        }

        send({ type: 'done', text: fullText.trim() });
      } catch (error) {
        console.error('Voice chat failed, using fallback:', error);
        const reply = fallbackReply(place, last.content);
        send({ type: 'say', text: reply });
        send({ type: 'done', text: reply, fallback: true });
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson',
      'Cache-Control': 'no-store'
    }
  });
}
