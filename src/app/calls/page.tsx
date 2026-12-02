'use client';

import { useEffect, useState } from 'react';
import AppNav from '@/components/AppNav';
import BlurText from '@/components/BlurText';
import CountUp from '@/components/CountUp';
import FadeContent from '@/components/FadeContent';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { formatDistance } from '@/lib/geo';
import { mapCallLog, mapProfile, type CallLogRow, type ProfileRow } from '@/lib/mappers';
import type { CallLogEntry, CallOutcome, UserProfile } from '@/types/location';

function outcomeBadge(outcome: CallOutcome, strikeLevel: number): { label: string; tone: string } {
  if (outcome === 'walked_away') return { label: 'Walked away', tone: 'retro-tag-ok' };
  if (outcome === 'buddy_alerted') return { label: 'Buddy alerted', tone: 'retro-tag-danger' };
  if (outcome === 'relapse') return { label: 'Relapse', tone: 'retro-tag-danger' };
  if (outcome === 'ignored') return { label: `Ignored · Strike ${strikeLevel}`, tone: 'retro-tag-amber' };
  return { label: strikeLevel > 1 ? `Strike ${strikeLevel}` : 'Logged', tone: '' };
}

export default function CaughtLogPage() {
  const [logs, setLogs] = useState<CallLogEntry[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([fetch('/api/calls/log'), fetch('/api/profile')])
      .then(async ([logsRes, profRes]) => {
        if (logsRes.ok) {
          const data = (await logsRes.json()) as { logs: CallLogRow[] };
          setLogs(data.logs.map(mapCallLog));
        }
        if (profRes.ok) {
          const pData = (await profRes.json()) as { profile: ProfileRow };
          setProfile(mapProfile(pData.profile));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const escapes = profile?.cleanEscapes ?? logs.filter((l) => l.outcome === 'walked_away').length;
  const relapses =
    profile?.relapses ??
    logs.filter((l) => l.outcome === 'relapse' || l.outcome === 'buddy_alerted').length;
  const savedTotal = escapes * (profile?.avgSpendNaira ?? 3500);

  return (
    <div className="min-h-dvh text-ink">
      <AppNav />

      <main className="mx-auto max-w-3xl px-5 pb-28 pt-8">
        <div className="mb-6 border-b-2 border-ink pb-5">
          <h1 className="m-0" aria-label="Caught Log">
            <BlurText
              text="Caught Log"
              animateBy="words"
              direction="bottom"
              delay={45}
              blur={3}
              distance={14}
              trigger="load"
              className="text-3xl font-bold tracking-tight text-ink"
            />
          </h1>
          <p className="m-0 mt-1.5 text-sm font-medium text-muted">
            Every close call, phone ring, and excuse stays on the record.
          </p>
        </div>

        <section className="retro-panel mb-7">
          <RetroWindowHeader title="Accountability Scorecard" />
          <div className="grid grid-cols-2 gap-3 bg-tray p-3 sm:grid-cols-4">
            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[10px]">Clean escapes</span>
              <strong className="pixel crt-green mt-2 block text-2xl font-bold">
                <CountUp to={escapes} mode="roll" duration={0.8} trigger="load" />
              </strong>
            </div>

            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[10px]">Current streak</span>
              <strong className="pixel crt-amber mt-2 block text-2xl font-bold">
                <CountUp to={profile?.currentStreak ?? 0} mode="roll" duration={0.8} trigger="load" />
              </strong>
            </div>

            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[10px]">Relapses</span>
              <strong className="pixel mt-2 block text-2xl font-bold text-[var(--color-danger)]">
                <CountUp to={relapses} mode="roll" duration={0.8} trigger="load" />
              </strong>
            </div>

            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[10px]">Est. saved (₦)</span>
              <strong className="pixel crt-amber mt-2 block text-2xl font-bold">
                <CountUp to={savedTotal} mode="roll" duration={0.8} trigger="load" />
              </strong>
            </div>
          </div>
        </section>

        {loading ? (
          <div className="retro-panel p-6 text-sm font-medium text-muted">
            Loading your history…
          </div>
        ) : logs.length === 0 ? (
          <div className="retro-panel">
            <RetroWindowHeader title="No calls yet" />
            <div className="p-8 text-sm font-medium text-muted">
              Clean sheet so far. Keep walking past your blocked spots without triggering a call.
            </div>
          </div>
        ) : (
          <FadeContent trigger="mount" stagger={0.05} className="flex flex-col gap-5">
            {logs.map((entry, idx) => (
              <article key={entry.id} className="retro-panel">
                <RetroWindowHeader
                  title={`Call ${logs.length - idx} · ${entry.zoneName}`}
                  rightSlot={
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold capitalize">
                      <span
                        className={`retro-led ${
                          entry.status === 'declined' ? 'retro-led-danger' : 'retro-led-ok'
                        }`}
                        aria-hidden
                      />
                      {entry.status}
                    </span>
                  }
                />

                <div className="flex flex-col gap-3.5 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-ink pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="m-0 text-base font-bold text-ink">{entry.zoneName}</h2>
                      {(() => {
                        const badge = outcomeBadge(entry.outcome, entry.strikeLevel);
                        return <span className={`retro-tag ${badge.tone}`}>{badge.label}</span>;
                      })()}
                    </div>
                    <p className="mono m-0 text-xs font-medium text-muted">
                      {new Date(entry.timestamp).toLocaleString()} · {formatDistance(entry.distanceMeters)} away ·{' '}
                      {entry.channel === 'browser' ? 'In-app call' : 'Phone call'}
                    </p>
                  </div>

                  {entry.note && (
                    <div className="retro-well px-4 py-2 text-xs font-semibold text-ink">
                      {entry.note}
                    </div>
                  )}

                  {entry.excuse && (
                    <div className="retro-well px-4 py-2.5 text-xs font-medium text-ink">
                      <span className="font-bold text-ink">Your excuse: </span>
                      &ldquo;{entry.excuse}&rdquo;
                    </div>
                  )}

                  {entry.transcript.length > 0 && (
                    <div className="crt-screen flex flex-col gap-2 p-4 text-sm">
                      {entry.transcript.map((turn, tIdx) => (
                        <div key={tIdx} className="mono leading-relaxed text-[13px]">
                          <span
                            className={`font-bold ${
                              turn.role === 'guard' ? 'crt-amber' : 'crt-green'
                            }`}
                          >
                            {turn.role === 'guard' ? 'Limit: ' : 'You: '}
                          </span>
                          <span>{turn.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </FadeContent>
        )}
      </main>
    </div>
  );
}
