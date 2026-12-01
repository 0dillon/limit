'use client';

import { useEffect, useRef, useState } from 'react';
import { PhoneCall, Volume2, Square } from 'lucide-react';
import { animate, stagger } from 'animejs';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { buildOpeningLine } from '@/lib/geo';

export function LandingPreview() {
  const [speaking, setSpeaking] = useState(false);
  const barsRef = useRef<HTMLDivElement>(null);
  const sampleLine = buildOpeningLine({ name: 'Chicken Republic' });

  useEffect(() => {
    const container = barsRef.current;
    if (!container) return;
    const bars = container.querySelectorAll('.eq-bar');
    if (!speaking) {
      animate(bars, {
        scaleY: 0.2,
        duration: 180,
        ease: 'outQuad'
      });
      return;
    }

    const anim = animate(bars, {
      scaleY: [0.2, 1, 0.35, 0.85, 0.25],
      duration: 640,
      delay: stagger(70),
      ease: 'steps(4)',
      loop: true
    });

    return () => {
      anim.pause();
    };
  }, [speaking]);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const previewVoice = async () => {
    if (typeof window === 'undefined') return;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (speaking) {
      setSpeaking(false);
      return;
    }

    setSpeaking(true);
    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sampleLine, accent: 'yoruba', gender: 'female' })
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          setSpeaking(false);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          setSpeaking(false);
        };
        await audio.play();
        return;
      }
    } catch {
      // Fallback to Web Speech
    }

    if (!('speechSynthesis' in window)) {
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(sampleLine);
    u.rate = 0.96;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
  };

  return (
    <div className="retro-panel">
      <RetroWindowHeader
        title="Sample call preview"
        rightSlot={
          <span className="pixel inline-flex items-center gap-1.5 text-[10px]">
            <span className={`retro-led ${speaking ? 'retro-led-amber' : 'retro-led-ok'}`} aria-hidden />
            {speaking ? 'Playing' : 'Ready'}
          </span>
        }
      />

      <div className="bg-tray p-4">
        <div className="crt-screen p-4">
          <div className="mb-4 flex items-center justify-between border-b border-[var(--color-crt-border)] pb-3">
            <div className="flex items-center gap-2.5">
              <PhoneCall className="h-4 w-4 crt-amber" />
              <div>
                <p className="pixel m-0 text-xs">Limit Guard Call</p>
                <p className="mono crt-muted m-0 mt-0.5 text-[11px]">
                  Near Chicken Republic
                </p>
              </div>
            </div>
            <span className="pixel crt-amber border border-[var(--color-amber-border)] px-2 py-0.5 text-xs font-bold">
              18 m
            </span>
          </div>

          <div className="mb-4 border border-[var(--color-crt-border)] bg-[var(--color-crt-well)] p-3">
            <p className="mono m-0 text-sm leading-relaxed">{sampleLine}</p>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div
              ref={barsRef}
              aria-hidden
              className="flex h-6 flex-1 items-end gap-1 border border-[var(--color-crt-border)] bg-[var(--color-crt-well)] px-2 py-1"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((idx) => (
                <span
                  key={idx}
                  className="eq-bar block h-full flex-1 origin-bottom bg-[var(--color-amber)]"
                  style={{ transform: 'scaleY(0.2)' }}
                />
              ))}
            </div>
            <span className="pixel crt-muted text-[10px] font-semibold">
              {speaking ? 'Speaking' : 'Standby'}
            </span>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 pt-1">
          <span className="text-xs font-medium text-muted">Voice accountability alert</span>
          <button
            type="button"
            onClick={previewVoice}
            className="ui-btn ui-btn-primary whitespace-nowrap"
          >
            {speaking ? (
              <>
                <Square className="h-3.5 w-3.5" />
                Stop voice
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" />
                Hear the call
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default LandingPreview;
