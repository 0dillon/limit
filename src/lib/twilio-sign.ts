import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

export function signTwilioToken(payload: string): string {
  const secret = process.env.TWILIO_AUTH_TOKEN || '';
  if (!secret) return '';
  return createHmac('sha256', secret).update(payload).digest('hex').slice(0, 24);
}

export function verifyTwilioToken(payload: string, sig: string): boolean {
  const expected = signTwilioToken(payload);
  if (!expected || !sig) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
