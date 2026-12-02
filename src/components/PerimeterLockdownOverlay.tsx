'use client';

import { useEffect, useState } from 'react';
import { Footprints, Lock, PhoneCall, ShieldAlert, Siren, Unlock } from 'lucide-react';
import HoldButton from '@/components/kokonutui/hold-button';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { formatDistance } from '@/lib/geo';
import type { BannedZone } from '@/types/location';

type LockdownMode = 'ignored' | 'post_call_breach';

type PerimeterLockdownOverlayProps = {
  zone: BannedZone;
  mode: LockdownMode;
  distanceMeters: number;
  unlockDistanceMeters: number;
  strikeLevel: number;
  redialSecondsLeft: number | null;
  buddyLabel?: string;
  demoWalk: boolean;
  onDemoStepAway?: () => void;
  onEmergencyBreak: (excuse: string) => Promise<void> | void;
  onTriggerRedialNow?: () => void;
};

const LOCKED_APPS = [
  'WhatsApp · LOCKED',
  'Instagram · LOCKED',
  'Payment Apps · LOCKED',
  'Settings · LOCKED'
];

export default function PerimeterLockdownOverlay({
  zone,
  mode,
  distanceMeters,
  unlockDistanceMeters,
  strikeLevel,
  redialSecondsLeft,
  buddyLabel,
  demoWalk,
  onDemoStepAway,
  onEmergencyBreak,
  onTriggerRedialNow
}: PerimeterLockdownOverlayProps) {
  const [showOverride, setShowOverride] = useState(false);
  const [excuse, setExcuse] = useState('');
  const [breaking, setBreaking] = useState(false);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const id = setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const metersNeeded = Math.max(1, unlockDistanceMeters - distanceMeters);
  const progressPct = Math.min(
    100,
    Math.max(4, Math.round((distanceMeters / Math.max(1, unlockDistanceMeters)) * 100))
  );

  const handleBreakLock = async () => {
    if (excuse.trim().length < 10 || breaking) return;
    setBreaking(true);
    try {
      await onEmergencyBreak(excuse.trim());
    } finally {
      setBreaking(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Phone perimeter lockdown active"
      className="fixed inset-0 z-[1500] flex flex-col justify-between overflow-y-auto bg-[var(--color-crt)] p-2.5 text-[var(--color-crt-text)] sm:p-4"
    >
      {/* Simulated hardware phone lock status strip */}
      <div className="mx-auto flex w-full max-w-lg items-center justify-between border border-[var(--color-crt-border)] bg-black/50 px-3.5 py-2 text-xs">
        <span className="mono flex items-center gap-2 font-bold">
          <span className="retro-led retro-led-danger" aria-hidden />
          LIMIT OS LOCK ({clock})
        </span>
        <span className="pixel crt-amber text-[10px]">
          STRIKE {strikeLevel}/2 · LOCKED
        </span>
      </div>

      {/* Main retro-brutalist lockdown chassis */}
      <div className="retro-panel mx-auto my-2 w-full max-w-lg text-ink">
        <RetroWindowHeader
          title="PHONE LOCKED · LEAVE THE AREA"
          rightSlot={
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-danger)]">
              <Lock className="h-3.5 w-3.5" />
              ACTIVE
            </span>
          }
        />

        <div className="flex flex-col gap-3 bg-tray p-3.5 sm:p-4">
          <div className="crt-screen flex flex-col items-center gap-2 border-2 border-ink px-4 py-3.5 text-center">
            <div className="inline-flex h-11 w-11 items-center justify-center border-2 border-[var(--color-amber-border)] bg-[var(--color-amber-bg)] crt-amber">
              <ShieldAlert className="h-5 w-5" />
            </div>

            <p className="pixel crt-amber m-0 text-xs font-bold">
              {mode === 'ignored'
                ? 'CALL IGNORED · DEVICE LOCKED'
                : 'PICKED UP & STILL INSIDE · DEVICE LOCKED'}
            </p>

            <h1 className="m-0 text-xl font-bold tracking-tight text-[var(--color-crt-text)]">
              Walk away from {zone.name}
            </h1>

            <p className="mono crt-muted m-0 max-w-md text-xs leading-relaxed">
              Your phone stays locked on this screen until your live GPS moves outside the{' '}
              <strong className="crt-amber">{formatDistance(unlockDistanceMeters)}</strong> safety perimeter.
            </p>

            {zone.reason && (
              <div className="mt-1 border border-[var(--color-crt-border)] bg-black/40 px-3 py-1.5 text-xs">
                <span className="crt-muted">Your promise: </span>
                <span className="font-semibold text-[var(--color-crt-text)]">&ldquo;{zone.reason}&rdquo;</span>
              </div>
            )}
          </div>

          {/* Live distance escape meter */}
          <div className="border-2 border-ink bg-tile p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-bold text-ink">Distance to clear</span>
              <span className="pixel text-sm font-bold text-[var(--color-danger)]">
                {formatDistance(metersNeeded)} left
              </span>
            </div>

            <div className="mt-2.5 h-5 w-full border-2 border-ink bg-well p-0.5">
              <div
                className="h-full w-full origin-left bg-[var(--rb-accent)] transition-transform duration-300"
                style={{ transform: `scaleX(${progressPct / 100})` }}
              />
            </div>

            <div className="mono mt-2 flex items-center justify-between text-[11px] font-semibold text-muted">
              <span>Now: {formatDistance(distanceMeters)} away</span>
              <span>Safe line: {formatDistance(unlockDistanceMeters)}</span>
            </div>
          </div>

          {/* Escalation countdown or Strike 2 notice */}
          {redialSecondsLeft !== null && redialSecondsLeft > 0 ? (
            <div className="crt-screen flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
              <span className="mono flex items-center gap-2 font-semibold">
                <Siren className="h-4 w-4 shrink-0 text-[var(--color-amber)]" />
                <span>
                  Strike {strikeLevel + 1} redial in{' '}
                  <strong className="crt-amber">{redialSecondsLeft}s</strong>
                  {buddyLabel ? ` · alerts ${buddyLabel}` : ''}
                </span>
              </span>
              {onTriggerRedialNow && (
                <button
                  type="button"
                  onClick={onTriggerRedialNow}
                  className="border border-[var(--color-crt-border)] bg-black/50 px-2.5 py-1 text-[11px] font-bold text-[var(--color-amber)] hover:bg-black/80"
                >
                  Ring now
                </button>
              )}
            </div>
          ) : (
            <div className="crt-screen flex items-center gap-2 px-4 py-3 text-xs">
              <PhoneCall className="h-4 w-4 shrink-0 text-[var(--color-amber)]" />
              <span className="mono crt-muted">
                Waiting for GPS movement beyond {formatDistance(unlockDistanceMeters)} to clear lock…
              </span>
            </div>
          )}

          {/* Visual phone lockdown grid */}
          <div className="grid grid-cols-2 gap-2">
            {LOCKED_APPS.map((label) => (
              <div
                key={label}
                className="retro-well flex items-center gap-2 px-3 py-2 text-[11px] font-bold text-muted"
              >
                <Lock className="h-3 w-3 shrink-0 text-[var(--color-danger)]" />
                <span className="mono truncate">{label}</span>
              </div>
            ))}
          </div>

          {/* Actions: Demo fast step-out + Hard Emergency Override */}
          <div className="flex flex-col gap-2 border-t-2 border-ink pt-3">
            {demoWalk && onDemoStepAway && (
              <button
                type="button"
                onClick={onDemoStepAway}
                className="ui-btn ui-btn-primary min-h-10 w-full whitespace-nowrap text-xs"
              >
                <Footprints className="h-4 w-4" />
                Step outside (+80m)
              </button>
            )}

            {!showOverride ? (
              <button
                type="button"
                onClick={() => setShowOverride(true)}
                className="ui-btn min-h-9 w-full whitespace-nowrap text-xs text-muted"
              >
                <Unlock className="h-3.5 w-3.5" />
                I went in anyway
              </button>
            ) : (
              <div className="retro-well flex flex-col gap-2.5 p-3">
                <p className="m-0 text-xs font-bold text-[var(--color-danger)]">
                  Breaking lock resets your Clean Streak to 0, records a Relapse
                  {buddyLabel ? `, and alerts ${buddyLabel}` : ''}.
                </p>
                <textarea
                  className="ui-input min-h-16 resize-none text-xs"
                  value={excuse}
                  onChange={(e) => setExcuse(e.target.value)}
                  placeholder="Write why you broke your rule (at least 10 characters)…"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="ui-btn min-h-9 px-3 text-xs"
                    onClick={() => {
                      setShowOverride(false);
                      setExcuse('');
                    }}
                  >
                    Cancel
                  </button>
                  <HoldButton
                    variant="red"
                    holdDuration={1600}
                    disabled={excuse.trim().length < 10 || breaking}
                    className="h-9 flex-1 whitespace-nowrap rounded-none border border-ink px-3 text-xs font-bold [box-shadow:var(--shadow-key)]"
                    holdingLabel="Keep holding…"
                    completeLabel="Lock broken"
                    onHoldComplete={() => void handleBreakLock()}
                  >
                    {breaking ? 'Logging…' : 'Hold to break lock'}
                  </HoldButton>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="mono crt-muted mx-auto m-0 max-w-lg text-center text-[11px]">
        Lock clears automatically when GPS reads outside {formatDistance(unlockDistanceMeters)}.
      </p>
    </div>
  );
}
