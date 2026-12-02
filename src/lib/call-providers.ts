import 'server-only';
import { buildLimitSystemPrompt } from '@/lib/prompt';
import { saveCallContext } from '@/lib/call-context-store';
import { ipv4HttpsRequest } from '@/lib/ipv4-fetch';
import { generateSaharaWav } from '@/lib/sahara';
import { signTwilioToken } from '@/lib/twilio-sign';

export type OutboundCallRequest = {
  phoneNumber: string;
  place: string;
  address?: string;
  distanceMeters: number;
  reason?: string;
  openingLine: string;
  voiceAccent?: string;
  voiceGender?: 'female' | 'male';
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

export function getPublicBaseUrl(): string {
  const explicit = (process.env.LIMIT_PUBLIC_URL || '').trim();
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
    : '';
  const vercelPreview = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.trim()}` : '';
  const chosen = explicit || vercelProd || vercelPreview;
  if (!chosen || chosen.includes('example.com')) return '';
  return chosen.replace(/\/$/, '');
}

export function getProviderReadiness(): ProviderReadiness {
  const publicUrl = getPublicBaseUrl();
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
    publicHttps: publicUrl.startsWith('https://'),
    defaultPhone: (process.env.DEFAULT_USER_PHONE || '').trim()
  };
}

export async function placeVapiCall(input: OutboundCallRequest): Promise<{ providerCallId: string }> {
  const apiKey = process.env.VAPI_API_KEY;
  const phoneNumberId = process.env.VAPI_PHONE_NUMBER_ID;
  if (!apiKey || !phoneNumberId) {
    throw new Error('Vapi requires VAPI_API_KEY and VAPI_PHONE_NUMBER_ID');
  }

  const publicUrl = getPublicBaseUrl();
  const hasSaharaWebhook =
    Boolean(process.env.SAHARA_API_KEY) &&
    Boolean(process.env.VAPI_WEBHOOK_SECRET) &&
    publicUrl.startsWith('https://');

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
  await saveCallContext({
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
  await saveCallContext({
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

async function twilioApiRequest<T>(
  path: string,
  sid: string,
  token: string,
  options: { method?: 'GET' | 'POST'; form?: URLSearchParams; timeoutMs?: number } = {}
): Promise<{ status: number; json: T }> {
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const headers: Record<string, string> = { Authorization: `Basic ${auth}` };
  let body: string | undefined;
  if (options.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = options.form.toString();
  }

  let res: { status: number; body: Buffer } | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await ipv4HttpsRequest(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}${path}`,
        {
          method: options.method ?? 'GET',
          headers,
          body,
          timeoutMs: options.timeoutMs ?? 12_000
        }
      );
      if (res.status < 500) break;
    } catch (err) {
      lastErr = err;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
  }

  if (!res) {
    throw lastErr instanceof Error ? lastErr : new Error('Twilio API unreachable');
  }

  const parsed = JSON.parse(res.body.toString('utf8')) as T;
  return { status: res.status, json: parsed };
}

export async function placeTwilioCall(input: OutboundCallRequest): Promise<{ providerCallId: string }> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = (process.env.TWILIO_PHONE_NUMBER || '').trim();
  if (!sid || !token || !from) {
    throw new Error('Twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER');
  }

  const ctx = await saveCallContext({
    provider: 'twilio',
    phoneNumber: input.phoneNumber,
    place: input.place,
    address: input.address,
    distanceMeters: input.distanceMeters,
    reason: input.reason,
    openingLine: input.openingLine,
    voiceAccent: input.voiceAccent,
    voiceGender: input.voiceGender,
    history: [{ role: 'assistant', content: input.openingLine }]
  });

  const publicUrl = getPublicBaseUrl();
  const hasPublicWebhook = publicUrl.startsWith('https://');

  if (hasPublicWebhook && process.env.SAHARA_API_KEY) {
    // Pre-warm opening line WAV while the phone rings so answer playback starts immediately.
    void generateSaharaWav(input.openingLine, {
      accent: input.voiceAccent,
      gender: input.voiceGender
    }).catch(() => {});
  }

  // Keep parameters strictly to To, From, and Url — Twilio Trial rejects extra options like Timeout or Method.
  const form = new URLSearchParams();
  form.set('To', input.phoneNumber);
  form.set('From', from);

  if (hasPublicWebhook) {
    const sig = signTwilioToken(ctx.id);
    form.set('Url', `${publicUrl}/api/twilio/twiml?ref=${encodeURIComponent(ctx.id)}&sig=${sig}`);
  } else {
    const spoken = input.reason
      ? `${input.openingLine}. Remember why you blocked ${input.place}: ${input.reason}. Turn around now.`
      : input.openingLine;
    form.set('Url', `https://twimlets.com/message?Message=${encodeURIComponent(spoken)}`);
  }

  const { status, json: data } = await twilioApiRequest<{
    sid?: string;
    code?: number;
    message?: string;
  }>('/Calls.json', sid, token, { method: 'POST', form, timeoutMs: 12_000 });

  if (status < 200 || status >= 300 || !data.sid) {
    const codePart = data.code ? ` code ${data.code}` : '';
    throw new Error(
      `Twilio call failed (${status}${codePart}): ${data.message || 'Unknown error'}`
    );
  }

  return { providerCallId: data.sid };
}

export async function getTwilioCallStatus(callSid: string): Promise<{
  status: string;
  duration: number;
  forwardedFrom: string | null;
}> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  if (!sid || !token) {
    throw new Error('Twilio credentials missing');
  }
  const { status, json: data } = await twilioApiRequest<{
    status?: string;
    duration?: string;
    forwarded_from?: string | null;
    message?: string;
  }>(`/Calls/${encodeURIComponent(callSid)}.json`, sid, token, { timeoutMs: 6000 });

  if (status < 200 || status >= 300) {
    throw new Error(data.message || `Status fetch failed (${status})`);
  }
  return {
    status: data.status || 'unknown',
    duration: Number(data.duration || 0),
    forwardedFrom: data.forwarded_from || null
  };
}

/**
 * Sends a Twilio SMS alert to an accountability buddy when a user relapses or ignores escalation.
 */
export async function sendBuddyAlertSms(
  toNumber: string,
  messageBody: string
): Promise<{ sent: boolean; messageSid?: string; error?: string }> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = (process.env.TWILIO_PHONE_NUMBER || '').trim();
  if (!sid || !token || !from || !isE164(toNumber)) {
    return { sent: false, error: 'Twilio SMS not configured or buddy number missing.' };
  }

  const form = new URLSearchParams();
  form.set('To', toNumber.trim());
  form.set('From', from);
  form.set('Body', messageBody.slice(0, 480));

  try {
    const { status, json } = await twilioApiRequest<{ sid?: string; message?: string }>(
      '/Messages.json',
      sid,
      token,
      { method: 'POST', form, timeoutMs: 10_000 }
    );
    if (status < 200 || status >= 300 || !json.sid) {
      return { sent: false, error: json.message || `Twilio SMS failed (${status})` };
    }
    return { sent: true, messageSid: json.sid };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : 'SMS request failed' };
  }
}
