import 'server-only';
import { buildLimitSystemPrompt } from '@/lib/prompt';
import { saveCallContext } from '@/lib/call-context-store';
import { escapeXml, signTwilioToken } from '@/lib/twilio-sign';

export type OutboundCallRequest = {
  phoneNumber: string;
  place: string;
  address?: string;
  distanceMeters: number;
  reason?: string;
  openingLine: string;
};

export type ProviderReadiness = {
  saharaTts: boolean;
  stt: boolean;
  llm: boolean;
  vapi: boolean;
  bimpe: boolean;
  twilio: boolean;
  publicHttps: boolean;
  defaultPhone: string;
};

const BIMPE_BASE = 'https://api.bimpe.ai/api/v1/console';

export function isE164(phone: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(phone.trim());
}

export function getProviderReadiness(): ProviderReadiness {
  const publicUrl = (process.env.LIMIT_PUBLIC_URL || '').trim();
  return {
    saharaTts: Boolean(process.env.SAHARA_API_KEY),
    stt: Boolean(process.env.GROQ_API_KEY || process.env.SAHARA_API_KEY || process.env.GEMINI_API_KEY),
    llm: Boolean(process.env.VOICE_LLM_API_KEY || process.env.GEMINI_API_KEY),
    vapi: Boolean(process.env.VAPI_API_KEY && process.env.VAPI_PHONE_NUMBER_ID),
    bimpe: Boolean(process.env.BIMPE_API_KEY && process.env.BIMPE_AGENT_ID),
    twilio: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_PHONE_NUMBER
    ),
    publicHttps: publicUrl.startsWith('https://') && !publicUrl.includes('example.com'),
    defaultPhone: (process.env.DEFAULT_USER_PHONE || '').trim()
  };
}

export async function placeVapiCall(input: OutboundCallRequest): Promise<{ providerCallId: string }> {
  const apiKey = process.env.VAPI_API_KEY;
  const phoneNumberId = process.env.VAPI_PHONE_NUMBER_ID;
  if (!apiKey || !phoneNumberId) {
    throw new Error('Vapi requires VAPI_API_KEY and VAPI_PHONE_NUMBER_ID');
  }

  const publicUrl = (process.env.LIMIT_PUBLIC_URL || '').replace(/\/$/, '');
  const hasSaharaWebhook =
    Boolean(process.env.SAHARA_API_KEY) &&
    Boolean(process.env.VAPI_WEBHOOK_SECRET) &&
    publicUrl.startsWith('https://') &&
    !publicUrl.includes('example.com');

  const systemPrompt = buildLimitSystemPrompt(input.place, input.distanceMeters, input.reason);
  const voiceConfig = hasSaharaWebhook
    ? {
        provider: 'custom-voice',
        server: {
          url: `${publicUrl}/api/tts/sahara`,
          secret: process.env.VAPI_WEBHOOK_SECRET,
          timeoutSeconds: 45
        },
        chunkPlan: { enabled: true, minCharacters: 20 }
      }
    : undefined;

  const assistantId = process.env.VAPI_ASSISTANT_ID;
  const payload = assistantId
    ? {
        phoneNumberId,
        assistantId,
        customer: { number: input.phoneNumber },
        assistantOverrides: {
          firstMessage: input.openingLine,
          ...(voiceConfig ? { voice: voiceConfig } : {}),
          model: {
            provider: 'openai',
            model: 'gpt-4o-mini',
            messages: [{ role: 'system', content: systemPrompt }]
          }
        },
        metadata: { place: input.place, distanceMeters: input.distanceMeters }
      }
    : {
        phoneNumberId,
        customer: { number: input.phoneNumber },
        assistant: {
          name: 'Limit Guard',
          firstMessage: input.openingLine,
          model: {
            provider: 'openai',
            model: 'gpt-4o-mini',
            messages: [{ role: 'system', content: systemPrompt }]
          },
          ...(voiceConfig ? { voice: voiceConfig } : {}),
          transcriber: { provider: 'deepgram', model: 'nova-2', language: 'en' },
          silenceTimeoutSeconds: 180,
          maxDurationSeconds: 300,
          ...(hasSaharaWebhook
            ? {
                server: {
                  url: `${publicUrl}/api/vapi/webhook`,
                  secret: process.env.VAPI_WEBHOOK_SECRET
                }
              }
            : {})
        },
        metadata: { place: input.place, distanceMeters: input.distanceMeters }
      };

  const response = await fetch('https://api.vapi.ai/call', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store'
  });

  if (!response.ok) {
    throw new Error(`Vapi call failed (${response.status}): ${await response.text()}`);
  }

  const data = (await response.json()) as { id: string };
  saveCallContext({
    provider: 'vapi',
    providerCallId: data.id,
    phoneNumber: input.phoneNumber,
    place: input.place,
    address: input.address,
    distanceMeters: input.distanceMeters,
    reason: input.reason,
    openingLine: input.openingLine
  });

  return { providerCallId: data.id };
}

export async function placeBimpeCall(input: OutboundCallRequest): Promise<{ providerCallId: string }> {
  const apiKey = process.env.BIMPE_API_KEY;
  const agentId = process.env.BIMPE_AGENT_ID;
  if (!apiKey || !agentId) {
    throw new Error('Bimpe requires BIMPE_API_KEY and BIMPE_AGENT_ID');
  }

  // Persist context before dialing so Bimpe's `get_call_context` tool reads it right away.
  saveCallContext({
    provider: 'bimpe',
    phoneNumber: input.phoneNumber,
    place: input.place,
    address: input.address,
    distanceMeters: input.distanceMeters,
    reason: input.reason,
    openingLine: input.openingLine
  });

  const response = await fetch(`${BIMPE_BASE}/agents/${agentId}/calls`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      destination: input.phoneNumber,
      is_test_call: false
    }),
    signal: AbortSignal.timeout(20_000),
    cache: 'no-store'
  });

  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as { data?: { status?: string; call_id?: string; detail?: string }; status?: string; call_id?: string; detail?: string; message?: string }) : null;

  if (!response.ok) {
    throw new Error(`Bimpe call failed (${response.status}): ${parsed?.message || parsed?.detail || text}`);
  }

  const result = parsed?.data ?? parsed;
  if (!result || result.status !== 'initiated' || !result.call_id) {
    throw new Error(`Bimpe call ${result?.status || 'error'}${result?.detail ? `: ${result.detail}` : ''}`);
  }

  return { providerCallId: result.call_id };
}

export async function placeTwilioCall(input: OutboundCallRequest): Promise<{ providerCallId: string }> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = (process.env.TWILIO_PHONE_NUMBER || '').trim();
  if (!sid || !token || !from) {
    throw new Error('Twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER');
  }

  const ctx = saveCallContext({
    provider: 'twilio',
    phoneNumber: input.phoneNumber,
    place: input.place,
    address: input.address,
    distanceMeters: input.distanceMeters,
    reason: input.reason,
    openingLine: input.openingLine,
    history: [{ role: 'assistant', content: input.openingLine }]
  });

  const publicUrl = (process.env.LIMIT_PUBLIC_URL || '').trim().replace(/\/$/, '');
  const hasPublicWebhook = publicUrl.startsWith('https://') && !publicUrl.includes('example.com');

  const form = new URLSearchParams();
  form.set('To', input.phoneNumber);
  form.set('From', from);

  if (hasPublicWebhook) {
    const sig = signTwilioToken(ctx.id);
    form.set('Url', `${publicUrl}/api/twilio/twiml?ref=${encodeURIComponent(ctx.id)}&sig=${sig}`);
    form.set('Method', 'POST');
  } else {
    const reminder = input.reason
      ? `<Pause length="1"/><Say voice="alice">${escapeXml(
          `Remember why you blocked ${input.place}: ${input.reason}. Turn around now.`
        )}</Say>`
      : '';
    form.set(
      'Twiml',
      `<Response><Say voice="alice">${escapeXml(input.openingLine)}</Say>${reminder}</Response>`
    );
  }

  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store'
    }
  );

  const data = (await response.json()) as { sid?: string; message?: string };
  if (!response.ok || !data.sid) {
    throw new Error(`Twilio call failed (${response.status}): ${data.message || 'Unknown error'}`);
  }

  return { providerCallId: data.sid };
}
