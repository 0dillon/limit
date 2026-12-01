'use client';

import { useEffect, useState } from 'react';
import AppNav from '@/components/AppNav';
import BlurText from '@/components/BlurText';
import CountUp from '@/components/CountUp';
import FadeContent from '@/components/FadeContent';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import { formatDistance } from '@/lib/geo';
import { mapCallLog, type CallLogRow } from '@/lib/mappers';
import type { CallLogEntry } from '@/types/location';

export default function CaughtLogPage() {
  const [logs, setLogs] = useState<CallLogEntry[]>([]);
  const [activeRulesCount, setActiveRulesCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([fetch('/api/calls/log'), fetch('/api/zones')])
      .then(async ([logsRes, zonesRes]) => {
        if (logsRes.ok) {
          const data = (await logsRes.json()) as { logs: CallLogRow[] };
          setLogs(data.logs.map(mapCallLog));
        }
        if (zonesRes.ok) {
          const zData = (await zonesRes.json()) as { zones: Array<{ active: boolean }> };
          setActiveRulesCount(zData.zones.filter((z) => z.active).length);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const answeredCount = logs.filter((l) => l.status === 'answered' || l.status === 'completed').length;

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
          <RetroWindowHeader title="Overview" />
          <div className="grid grid-cols-3 divide-x-2 divide-ink bg-tray p-3 gap-3">
            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[11px]">Times caught</span>
              <strong className="pixel crt-amber mt-2 block text-3xl font-bold">
                <CountUp to={logs.length} mode="roll" duration={0.8} trigger="load" />
              </strong>
            </div>

            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[11px]">Calls answered</span>
              <strong className="pixel crt-green mt-2 block text-3xl font-bold">
                <CountUp to={answeredCount} mode="roll" duration={0.8} trigger="load" />
              </strong>
            </div>

            <div className="crt-screen border-2 border-ink p-4">
              <span className="pixel crt-muted block text-[11px]">Active rules</span>
              <strong className="pixel crt-amber mt-2 block text-3xl font-bold">
                <CountUp to={activeRulesCount} mode="roll" duration={0.8} trigger="load" />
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
                    <h2 className="m-0 text-base font-bold text-ink">{entry.zoneName}</h2>
                    <p className="mono m-0 text-xs font-medium text-muted">
                      {new Date(entry.timestamp).toLocaleString()} · {formatDistance(entry.distanceMeters)} away ·{' '}
                      {entry.channel === 'browser' ? 'In-app call' : 'Phone call'}
                    </p>
                  </div>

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
