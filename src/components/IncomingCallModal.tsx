'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { animate, stagger } from 'animejs';
import { Mic, MicOff, Phone, PhoneOff, RotateCcw, Send, Volume2, VolumeX } from 'lucide-react';
import BlurText from '@/components/BlurText';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import SlideToConfirm from '@/components/kokonutui/slide-to-confirm';
import { formatDistance } from '@/lib/geo';
import {
  primeBrowserSpeech,
  SILENT_WAV_DATA_URI,
  speakBrowserFallback,
  startRingtone
} from '@/lib/ringtone';
import type { BannedZone, TranscriptTurn } from '@/types/location';

type CallSessionProps = {
  zone: BannedZone;
  distanceMeters: number;
  openingLine: string;
  voiceAccent: string;
  voiceGender: 'female' | 'male';
  phoneStatusNote: string | null;
  strikeLevel?: number;
  onAnswered: () => Promise<string | null> | string | null | void;
  onDeclined: () => void;
  onHangup?: (logId: string | null) => void;
  onTranscriptUpdate?: (logId: string | null, transcript: TranscriptTurn[], excuse?: string) => void;
  onClose: () => void;
};

type SpeechTask = {
  text: string;
  promise: Promise<Blob | null>;
};

const QUICK_REPLIES = [
  'I am just buying bottled water',
  'I am starving, just one small bite',
  'Okay I am turning back right now'
];

export default function IncomingCallModal({
  zone,
  distanceMeters,
  openingLine,
  voiceAccent,
  voiceGender,
  phoneStatusNote,
  strikeLevel = 1,
  onAnswered,
  onDeclined,
  onHangup,
  onTranscriptUpdate,
  onClose
}: CallSessionProps) {
  const [phase, setPhase] = useState<'ringing' | 'active'>('ringing');
  const [seconds, setSeconds] = useState(0);
  const [lines, setLines] = useState<TranscriptTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [muted, setMuted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [speakingNow, setSpeakingNow] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);

  const logIdRef = useRef<string | null>(null);
  const stopRingRef = useRef<(() => void) | null>(null);
  const queueRef = useRef<SpeechTask[]>([]);
  const playingRef = useRef(false);
  const generationRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mutedRef = useRef(false);
  const historyRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const eqAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const ringAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const openingWavPromiseRef = useRef<Promise<Blob | null> | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [lines]);

  useEffect(() => {
    if (!sheetRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    animate(sheetRef.current, {
      opacity: [0, 1],
      translateY: [14, 0],
      duration: 200,
      ease: 'outCubic'
    });
  }, []);

  useEffect(() => {
    if (phase !== 'ringing' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      ringAnimRef.current?.pause();
      return;
    }
    ringAnimRef.current = animate('.call-ring-box', {
      scale: [1, 1.08],
      duration: 450,
      loop: true,
      alternate: true,
      ease: 'steps(2)'
    });
    return () => {
      ringAnimRef.current?.pause();
    };
  }, [phase]);

  useEffect(() => {
    if (!speakingNow || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      eqAnimRef.current?.pause();
      return;
    }
    eqAnimRef.current = animate('.call-eq-bar', {
      scaleY: [0.45, 2.3],
      duration: 220,
      delay: stagger(60, { from: 'center' }),
      loop: true,
      alternate: true,
      ease: 'steps(3)'
    });
    return () => {
      eqAnimRef.current?.pause();
    };
  }, [speakingNow]);

  useEffect(() => {
    if (phase !== 'ringing') return;
    const stop = startRingtone();
    stopRingRef.current = stop;
    return () => {
      stop();
      stopRingRef.current = null;
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'active') return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  const stopAllAudio = useCallback(() => {
    generationRef.current += 1;
    queueRef.current = [];
    playingRef.current = false;
    setSpeakingNow(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => stopAllAudio, [stopAllAudio]);

  const fetchVoiceWav = useCallback(
    async (text: string): Promise<Blob | null> => {
      try {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, accent: voiceAccent, gender: voiceGender })
        });
        if (!res.ok) return null;
        return await res.blob();
      } catch {
        return null;
      }
    },
    [voiceAccent, voiceGender]
  );

  useEffect(() => {
    openingWavPromiseRef.current = fetchVoiceWav(openingLine);
  }, [fetchVoiceWav, openingLine]);

  const playBlob = useCallback(
    (blob: Blob, gen: number, textForFallback: string) => {
      return new Promise<boolean>((resolve) => {
        const url = URL.createObjectURL(blob);
        const el = audioRef.current ?? new Audio();
        audioRef.current = el;
        el.pause();
        el.onended = null;
        el.onerror = null;
        el.src = url;
        el.muted = mutedRef.current;

        const finish = (played: boolean) => {
          el.onended = null;
          el.onerror = null;
          URL.revokeObjectURL(url);
          resolve(played);
        };

        el.onended = () => finish(true);
        el.onerror = () => finish(false);
        el.onpause = () => {
          if (gen !== generationRef.current) finish(true);
        };

        el.play().catch(async () => {
          finish(false);
          if (!mutedRef.current && gen === generationRef.current) {
            setStatusLine('Browser muted auto-audio — using speech fallback (or tap Replay).');
            await speakBrowserFallback(textForFallback);
          }
        });
      });
    },
    []
  );

  const drainQueue = useCallback(async () => {
    playingRef.current = true;
    setSpeakingNow(true);
    const gen = generationRef.current;
    while (queueRef.current.length && gen === generationRef.current) {
      const next = queueRef.current.shift()!;
      const blob = await next.promise;
      if (gen !== generationRef.current) break;
      if (blob && blob.size > 100) {
        await playBlob(blob, gen, next.text);
      } else if (!mutedRef.current) {
        setStatusLine('Using device voice (Sahara audio unavailable).');
        await speakBrowserFallback(next.text);
      }
    }
    if (gen === generationRef.current) {
      playingRef.current = false;
      setSpeakingNow(false);
    }
  }, [playBlob]);

  const speakText = useCallback(
    (text: string, prefetched?: Promise<Blob | null> | null) => {
      queueRef.current.push({ text, promise: prefetched ?? fetchVoiceWav(text) });
      if (!playingRef.current) {
        void drainQueue();
      }
    },
    [drainQueue, fetchVoiceWav]
  );

  const primeAudioSynchronously = useCallback(() => {
    try {
      const el = audioRef.current ?? new Audio();
      audioRef.current = el;
      el.src = SILENT_WAV_DATA_URI;
      el.muted = false;
      void el.play().catch(() => {});
    } catch {
      // Ignore if blocked
    }
    primeBrowserSpeech();
  }, []);

  const handleAnswer = async () => {
    // Synchronously unlock both HTMLAudioElement & SpeechSynthesis inside user gesture!
    primeAudioSynchronously();
    stopRingRef.current?.();
    const initial: TranscriptTurn[] = [{ role: 'guard', text: openingLine }];
    setPhase('active');
    setLines(initial);
    historyRef.current = [{ role: 'assistant', content: openingLine }];
    speakText(openingLine, openingWavPromiseRef.current);

    try {
      const maybeId = await onAnswered();
      if (typeof maybeId === 'string') {
        logIdRef.current = maybeId;
      }
    } catch {
      // Logging error shouldn't interrupt call audio
    }
  };

  const handleDecline = () => {
    stopRingRef.current?.();
    stopAllAudio();
    onDeclined();
    onClose();
  };

  const handleHangup = () => {
    stopAllAudio();
    onHangup?.(logIdRef.current);
    onClose();
  };

  const toggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
    if (next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const sendMessage = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || thinking) return;

      generationRef.current += 1;
      queueRef.current = [];
      playingRef.current = false;
      setSpeakingNow(false);
      audioRef.current?.pause();
      audioRef.current = null;

      const afterUser: TranscriptTurn[] = [...lines, { role: 'user', text: clean }];
      setLines(afterUser);
      const nextHistory = [...historyRef.current, { role: 'user' as const, content: clean }];
      historyRef.current = nextHistory;
      setThinking(true);
      setStatusLine(null);

      try {
        const res = await fetch('/api/voice/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: nextHistory,
            place: zone.name,
            distanceMeters,
            reason: zone.reason
          })
        });
        if (!res.ok || !res.body) throw new Error('Could not reply');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let pending = '';
        let replyText = '';

        setLines((prev) => [...prev, { role: 'guard', text: '' }]);

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          pending += decoder.decode(value, { stream: true });
          const parts = pending.split('\n');
          pending = parts.pop() || '';
          for (const part of parts) {
            if (!part.trim()) continue;
            const evt = JSON.parse(part) as { type?: string; text?: string };
            if (evt.type === 'say' && evt.text) {
              replyText = replyText ? `${replyText} ${evt.text}` : evt.text;
              setLines((prev) => {
                const copy = [...prev];
                const last = copy[copy.length - 1];
                if (last && last.role === 'guard') {
                  copy[copy.length - 1] = { role: 'guard', text: replyText };
                }
                return copy;
              });
              speakText(evt.text);
            }
          }
        }

        if (replyText) {
          historyRef.current = [...nextHistory, { role: 'assistant', content: replyText }];
          const fullTranscript: TranscriptTurn[] = [...afterUser, { role: 'guard', text: replyText }];
          onTranscriptUpdate?.(logIdRef.current, fullTranscript, clean);
        }
      } catch {
        setStatusLine('Connection dropped for a moment. Try saying that again.');
      } finally {
        setThinking(false);
      }
    },
    [distanceMeters, lines, onTranscriptUpdate, speakText, thinking, zone.name, zone.reason]
  );

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = ['audio/webm;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;

        setStatusLine('Listening…');
        try {
          const res = await fetch('/api/stt', {
            method: 'POST',
            headers: { 'Content-Type': blob.type || 'audio/webm' },
            body: blob
          });
          const data = (await res.json()) as { text?: string };
          if (!res.ok || !data.text) {
            setStatusLine('Did not catch that. Type your reply below.');
            return;
          }
          setStatusLine(null);
          void sendMessage(data.text);
        } catch {
          setStatusLine('Could not transcribe audio. Type your reply below.');
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setStatusLine('Recording… tap the mic again when done.');
    } catch {
      setStatusLine('Microphone access blocked. Type your excuse below.');
    }
  };

  const formattedTimer = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center overflow-y-auto bg-[var(--color-backdrop)] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Limit call"
    >
      <div
        ref={sheetRef}
        className="retro-panel flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden"
      >
        <RetroWindowHeader
          title="Incoming call"
          rightSlot={
            <span className="pixel text-[10px] font-bold">
              {phase === 'ringing' ? 'Ringing' : formattedTimer}
            </span>
          }
        />
        <div className="flex flex-1 flex-col overflow-hidden bg-tray p-2.5">
        <div className="crt-screen flex shrink-0 flex-col items-center gap-2 px-5 pb-4 pt-4 text-center">
          <div className="call-ring-box inline-flex h-11 w-11 items-center justify-center border border-[var(--color-amber-border)] bg-[var(--color-amber-bg)] crt-amber">
            <Phone className="h-5 w-5" />
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`retro-led ${strikeLevel > 1 ? 'retro-led-danger' : 'retro-led-amber'}`}
              aria-hidden
            />
            <h2 className="pixel m-0 text-sm font-bold tracking-tight">
              {strikeLevel > 1 ? `Limit · Strike ${strikeLevel}` : 'Limit'}
            </h2>
            {speakingNow && (
              <span className="inline-flex h-4 items-center gap-1" aria-hidden="true">
                {[0, 1, 2, 3].map((b) => (
                  <span key={b} className="call-eq-bar h-2 w-1 bg-[var(--color-amber)]" />
                ))}
              </span>
            )}
          </div>

          <p className="mono crt-amber m-0 text-xs font-semibold">
            {phase === 'ringing'
              ? `You are ${formatDistance(distanceMeters)} from ${zone.name}`
              : `Connected (${formattedTimer}) · ${zone.name}`}
          </p>

          {phoneStatusNote && (
            <p className="crt-muted m-0 text-xs font-medium">{phoneStatusNote}</p>
          )}
        </div>

        {phase === 'ringing' ? (
          <div className="mt-2 flex flex-col gap-3 border border-ink bg-tile p-4">
            <div className="crt-screen p-3.5">
              <BlurText
                text={`“${openingLine}”`}
                animateBy="words"
                direction="bottom"
                delay={40}
                blur={3}
                distance={10}
                trigger="load"
                className="mono text-sm font-medium leading-relaxed"
              />
            </div>

            <SlideToConfirm
              className="max-w-none [&>div]:rounded-none [&>div]:border [&>div]:border-ink [&>div]:bg-well [&>div]:[box-shadow:var(--shadow-recessed)]"
              label="Slide to answer"
              confirmingLabel="Answering"
              doneLabel="Connected"
              resetAfter={null}
              onConfirm={handleAnswer}
            />

            <button type="button" className="ui-btn w-full" onClick={handleDecline}>
              <PhoneOff className="h-4 w-4" />
              {strikeLevel > 1 ? 'Ignore Strike 2 (Logs Relapse)' : 'Ignore call'}
            </button>
            <p className="mono m-0 text-center text-[11px] font-medium text-muted">
              {strikeLevel > 1
                ? 'Ignoring Strike 2 logs a relapse and notifies your accountability buddy.'
                : 'Ignoring does not clear the ban — Limit redials in 20s if you stay inside.'}
            </p>
          </div>
        ) : (
          <div className="mt-2 flex min-h-0 flex-1 flex-col border border-ink bg-tile">
            <div
              ref={scrollRef}
              aria-live="polite"
              className="retro-well m-2 flex min-h-32 flex-1 flex-col gap-2.5 overflow-y-auto p-3"
            >
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className={`max-w-[90%] px-3 py-2 text-sm leading-relaxed ${
                    line.role === 'guard'
                      ? 'crt-screen self-start'
                      : 'self-end border border-ink bg-tile text-ink [box-shadow:var(--shadow-hardware)]'
                  }`}
                >
                  <span
                    className={`mono mb-1 block text-[11px] font-bold ${
                      line.role === 'guard' ? 'crt-amber' : 'text-muted'
                    }`}
                  >
                    {line.role === 'guard' ? 'Limit' : 'You'}
                  </span>
                  {line.text || '…'}
                </div>
              ))}
            </div>

            <div className="flex shrink-0 flex-col gap-3 border-t border-ink bg-tray p-3.5">
              {statusLine && <p className="mono m-0 text-xs font-medium text-muted">{statusLine}</p>}

              <div className="flex flex-wrap gap-1.5">
                {QUICK_REPLIES.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    disabled={thinking}
                    onClick={() => void sendMessage(reply)}
                    className="border border-ink bg-tile px-2.5 py-1 text-xs font-semibold text-ink transition-colors hover:bg-well disabled:opacity-45"
                  >
                    {reply}
                  </button>
                ))}
              </div>

              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const val = draft;
                  setDraft('');
                  void sendMessage(val);
                }}
              >
                <button
                  type="button"
                  onClick={() => void toggleRecording()}
                  aria-label={recording ? 'Stop speaking' : 'Speak reply'}
                  className={`ui-btn h-10 w-10 shrink-0 p-0 ${recording ? 'ui-btn-danger' : ''}`}
                >
                  {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <input
                  className="ui-input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Explain yourself…"
                  disabled={thinking}
                />
                <button
                  type="submit"
                  aria-label="Send reply"
                  disabled={!draft.trim() || thinking}
                  className="ui-btn ui-btn-primary h-10 w-10 shrink-0 p-0"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>

              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button type="button" className="ui-btn min-h-9 px-3 text-xs" onClick={toggleMute}>
                    {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    {muted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    type="button"
                    className="ui-btn min-h-9 px-3 text-xs"
                    onClick={() => {
                      primeAudioSynchronously();
                      const lastGuard = [...lines].reverse().find((l) => l.role === 'guard');
                      if (lastGuard?.text) speakText(lastGuard.text);
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Replay
                  </button>
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn-danger min-h-9 px-4 text-xs"
                  onClick={handleHangup}
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  End call
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
