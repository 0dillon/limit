'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Lock, Pause, Play, Plus } from 'lucide-react';
import AppNav from '@/components/AppNav';
import BlurText from '@/components/BlurText';
import FadeContent from '@/components/FadeContent';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import HoldButton from '@/components/kokonutui/hold-button';
import { mapProfile, mapZone, type ProfileRow, type ZoneRow } from '@/lib/mappers';
import type { BannedZone, UserProfile } from '@/types/location';

export default function RulesPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [zones, setZones] = useState<BannedZone[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftReason, setDraftReason] = useState('');
  const [draftRadius, setDraftRadius] = useState(200);
  const [strictUnlockId, setStrictUnlockId] = useState<string | null>(null);
  const [strictExcuse, setStrictExcuse] = useState('');

  const loadRules = useCallback(async () => {
    try {
      const [pRes, zRes] = await Promise.all([fetch('/api/profile'), fetch('/api/zones')]);
      if (pRes.ok) {
        const pData = (await pRes.json()) as { profile: ProfileRow };
        setProfile(mapProfile(pData.profile));
      }
      if (zRes.ok) {
        const zData = (await zRes.json()) as { zones: ZoneRow[] };
        setZones(zData.zones.map(mapZone));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const saveEdit = async (id: string) => {
    const res = await fetch(`/api/zones/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: draftReason.trim(),
        radius_meters: draftRadius
      })
    });
    if (res.ok) {
      const data = (await res.json()) as { zone: ZoneRow };
      const updated = mapZone(data.zone);
      setZones((prev) => prev.map((z) => (z.id === id ? updated : z)));
      setEditingId(null);
    }
  };

  const toggleActive = async (zone: BannedZone) => {
    const res = await fetch(`/api/zones/${zone.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !zone.active })
    });
    if (res.ok) {
      const data = (await res.json()) as { zone: ZoneRow };
      const updated = mapZone(data.zone);
      setZones((prev) => prev.map((z) => (z.id === zone.id ? updated : z)));
    }
  };

  const deleteZone = async (zone: BannedZone) => {
    if (profile?.strictMode && strictUnlockId !== zone.id) {
      setStrictUnlockId(zone.id);
      setStrictExcuse('');
      return;
    }

    if (profile?.strictMode && strictExcuse.trim().length < 10) {
      return;
    }

    if (profile?.strictMode && strictExcuse.trim()) {
      await fetch('/api/calls/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          zone_id: zone.id,
          zone_name: zone.name,
          distance_meters: 0,
          channel: 'browser',
          status: 'completed',
          opening_line: `Removed rule for ${zone.name}`,
          excuse: strictExcuse.trim(),
          note: 'Strict Mode unlock excuse'
        })
      });
    }

    const res = await fetch(`/api/zones/${zone.id}`, { method: 'DELETE' });
    if (res.ok) {
      setZones((prev) => prev.filter((z) => z.id !== zone.id));
      setStrictUnlockId(null);
      setStrictExcuse('');
    }
  };

  return (
    <div className="min-h-dvh text-ink">
      <AppNav
        rightSlot={
          <Link href="/app" className="ui-btn ui-btn-primary min-h-9 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            Block a spot
          </Link>
        }
      />

      <main className="mx-auto max-w-3xl px-5 pb-28 pt-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink pb-5">
          <div>
            <h1 className="m-0" aria-label="Your Rules">
              <BlurText
                text="Your Rules"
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
              Every spot you banned and why you made the promise. Hold to remove: no 1-tap quitting.
            </p>
          </div>

          {profile?.strictMode && (
            <span className="retro-tag retro-tag-danger">
              <Lock className="h-3 w-3" />
              Strict Mode on
            </span>
          )}
        </div>

        {loading ? (
          <div className="retro-panel p-6 text-sm font-medium text-muted">Loading your rules…</div>
        ) : zones.length === 0 ? (
          <div className="retro-panel flex flex-col items-start gap-4 p-8">
            <p className="m-0 text-sm font-medium text-muted">
              You have not blocked any places yet.
            </p>
            <Link href="/app" className="ui-btn ui-btn-primary min-h-10 px-5 text-xs">
              Open Guard map to block a spot
            </Link>
          </div>
        ) : (
          <FadeContent trigger="mount" stagger={0.05} className="flex flex-col gap-5">
            {zones.map((zone, idx) => {
              const isEditing = editingId === zone.id;
              const isStrictPrompt = strictUnlockId === zone.id;

              return (
                <div key={zone.id} className="retro-panel">
                  <RetroWindowHeader
                    title={`Rule ${idx + 1} · ${zone.active ? 'Active' : 'Paused'}`}
                    rightSlot={
                      <span className="mono inline-flex items-center gap-1.5 text-xs font-bold">
                        <span
                          className={`retro-led ${zone.active ? 'retro-led-ok' : ''}`}
                          aria-hidden
                        />
                        {zone.active ? `${zone.radiusMeters} m block` : 'Paused'}
                      </span>
                    }
                  />
                  <div className="flex flex-col gap-4 p-5">
                    <div className="border-b border-dashed border-ink pb-3">
                      <h2 className="m-0 text-lg font-bold text-ink">{zone.name}</h2>
                      <p className="mono m-0 mt-1 truncate text-xs text-muted">
                        {zone.ruleType === 'category'
                          ? `Single rule watching ${zone.matchedPlaces.length} nearby places`
                          : zone.address || ''}
                      </p>
                    </div>

                    {isEditing ? (
                      <div className="retro-well flex flex-col gap-3 p-4">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-xs font-semibold text-ink">
                            Why you blocked this place
                          </label>
                          <input
                            className="ui-input"
                            value={draftReason}
                            onChange={(e) => setDraftReason(e.target.value)}
                            placeholder="e.g. Saving money and cutting fast food"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="text-xs font-semibold text-ink">
                            Trigger radius: <span className="mono">{draftRadius} m</span>
                          </label>
                          <input
                            type="range"
                            min={25}
                            max={1500}
                            step={5}
                            value={draftRadius}
                            onChange={(e) => setDraftRadius(Number(e.target.value))}
                            className="accent-mint"
                          />
                        </div>

                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="ui-btn ui-btn-primary min-h-9 px-4 text-xs"
                            onClick={() => void saveEdit(zone.id)}
                          >
                            Save changes
                          </button>
                          <button
                            type="button"
                            className="ui-btn min-h-9 px-4 text-xs"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="retro-well px-4 py-3">
                          <span className="mono mb-1 block text-[11px] font-semibold text-muted">
                            Why you banned this place
                          </span>
                          <p className="m-0 text-sm font-medium text-ink">
                            {zone.reason || 'No reason written yet. Edit to remind yourself.'}
                          </p>
                        </div>

                        {isStrictPrompt && (
                          <div className="retro-tag-danger flex flex-col gap-2 border border-[var(--color-danger)] p-4">
                            <span className="text-xs font-semibold">
                              Strict Mode: confess why you are removing this block (saved to Caught Log)
                            </span>
                            <input
                              className="ui-input"
                              value={strictExcuse}
                              onChange={(e) => setStrictExcuse(e.target.value)}
                              placeholder="Write at least 10 characters…"
                            />
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            className="ui-btn min-h-9 px-4 text-xs"
                            onClick={() => {
                              setEditingId(zone.id);
                              setDraftReason(zone.reason || '');
                              setDraftRadius(zone.radiusMeters);
                            }}
                          >
                            Edit why &amp; radius
                          </button>

                          <button
                            type="button"
                            className="ui-btn min-h-9 px-4 text-xs"
                            onClick={() => void toggleActive(zone)}
                          >
                            {zone.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            {zone.active ? 'Pause' : 'Resume'}
                          </button>

                          {isStrictPrompt ? (
                            <HoldButton
                              variant="red"
                              holdDuration={1800}
                              disabled={strictExcuse.trim().length < 10}
                              className="h-9 min-w-44 rounded-none border border-ink px-4 text-xs font-semibold [box-shadow:var(--shadow-key)]"
                              holdingLabel="Confessing & removing…"
                              completeLabel="Removed"
                              onHoldComplete={() => void deleteZone(zone)}
                            >
                              Hold to confirm removal
                            </HoldButton>
                          ) : (
                            <HoldButton
                              variant="red"
                              holdDuration={1400}
                              className="h-9 min-w-36 rounded-none border border-ink px-4 text-xs font-semibold [box-shadow:var(--shadow-key)]"
                              holdingLabel="Keep holding…"
                              completeLabel={profile?.strictMode ? 'Write excuse' : 'Removed'}
                              onHoldComplete={() => void deleteZone(zone)}
                            >
                              Hold to remove
                            </HoldButton>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </FadeContent>
        )}
      </main>
    </div>
  );
}
