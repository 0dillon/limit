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

export function speakBrowserFallback(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}
