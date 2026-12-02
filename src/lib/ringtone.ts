'use client';

/**
 * Generates an unmistakable incoming-call ringtone using Web Audio API
 * without bundling external MP3 assets.
 */
export function startRingtone(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => undefined;

  let stopped = false;
  const ctx = new AudioCtx();
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let vibrateId: ReturnType<typeof setInterval> | null = null;

  const playBurst = () => {
    if (stopped) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const tones = [
      { start: 0, dur: 0.35, f1: 440, f2: 480 },
      { start: 0.48, dur: 0.35, f1: 440, f2: 480 }
    ];

    for (const tone of tones) {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();
      oscA.type = 'sine';
      oscB.type = 'sine';
      oscA.frequency.setValueAtTime(tone.f1, now + tone.start);
      oscB.frequency.setValueAtTime(tone.f2, now + tone.start);

      gain.gain.setValueAtTime(0.0001, now + tone.start);
      gain.gain.exponentialRampToValueAtTime(0.09, now + tone.start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.dur);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(ctx.destination);

      oscA.start(now + tone.start);
      oscB.start(now + tone.start);
      oscA.stop(now + tone.start + tone.dur + 0.02);
      oscB.stop(now + tone.start + tone.dur + 0.02);
    }
  };

  playBurst();
  intervalId = setInterval(playBurst, 2200);

  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate([300, 150, 300]);
    vibrateId = setInterval(() => navigator.vibrate([300, 150, 300]), 2200);
  }

  return () => {
    stopped = true;
    if (intervalId) clearInterval(intervalId);
    if (vibrateId) clearInterval(vibrateId);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(0);
    }
    void ctx.close().catch(() => undefined);
  };
}

export function primeBrowserSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
    const blank = new SpeechSynthesisUtterance(' ');
    blank.volume = 0;
    blank.rate = 2;
    window.speechSynthesis.speak(blank);
  } catch {
    // Ignore on restricted environments
  }
}

export function speakBrowserFallback(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      resolve();
    };
    const guardTimer = setTimeout(finish, Math.max(4000, text.length * 95));

    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en[-_]NG/i.test(v.lang)) ||
        voices.find((v) => /en[-_]GB/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (preferred) utterance.voice = preferred;
      utterance.rate = 0.98;
      utterance.pitch = 1;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  });
}

export const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export async function pollPhoneCallStatus(
  providerCallId: string,
  phoneNumber: string,
  onStatus: (message: string) => void
): Promise<void> {
  const terminal = new Set(['completed', 'busy', 'no-answer', 'failed', 'canceled']);
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const res = await fetch(`/api/calls/status?sid=${encodeURIComponent(providerCallId)}`);
      if (!res.ok) continue;
      const data = (await res.json()) as {
        ok?: boolean;
        status?: string;
        duration?: number;
        forwardedFrom?: string | null;
      };
      if (!data.ok || !data.status) continue;
      const st = data.status;

      if (st === 'queued') {
        onStatus(`Dialing ${phoneNumber} via Twilio…`);
      } else if (st === 'ringing') {
        onStatus(`Phone (${phoneNumber}) is ringing now…`);
      } else if (st === 'in-progress') {
        onStatus(`Phone call answered on ${phoneNumber}.`);
      } else if (st === 'completed' && data.forwardedFrom) {
        onStatus(
          `Carrier forwarded ${phoneNumber} (${data.duration || 0}s) — check Silence Unknown Callers / spam block for +1 737 numbers.`
        );
      } else if (st === 'no-answer' || st === 'busy') {
        onStatus(
          `No answer on ${phoneNumber} (${st}) — check Silence Unknown Callers or carrier blocking.`
        );
      } else if (st === 'failed' || st === 'canceled') {
        onStatus(`Twilio could not complete call (${st}). Continuing in-app voice.`);
      } else if (st === 'completed') {
        onStatus(`Phone call finished (${data.duration || 0}s).`);
      }

      if (terminal.has(st)) break;
    } catch {
      // Ignore polling hiccup
    }
  }
}
