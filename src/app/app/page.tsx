'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Footprints,
  LocateFixed,
  MapPin,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  X
} from 'lucide-react';
import AppNav from '@/components/AppNav';
import IncomingCallModal from '@/components/IncomingCallModal';
import PerimeterLockdownOverlay from '@/components/PerimeterLockdownOverlay';
import RetroWindowHeader from '@/components/RetroWindowHeader';
import HoldButton from '@/components/kokonutui/hold-button';
import { getBestBrowserLocation, watchBestBrowserLocation } from '@/lib/browser-location';
import {
  buildOpeningLine,
  evaluateZones,
  findTriggerCandidate,
  formatDistance,
  haversineMeters,
  stepToward
} from '@/lib/geo';
import { pollPhoneCallStatus } from '@/lib/ringtone';
import { mapProfile, mapZone, type ProfileRow, type ZoneRow } from '@/lib/mappers';
import {
  DEFAULT_OPENING_TEMPLATE,
  type BannedZone,
  type GeoPoint,
  type TranscriptTurn,
  type UserProfile
} from '@/types/location';

const MapBoard = dynamic(() => import('@/components/MapBoard'), { ssr: false });

type ActiveModalState = {
  zone: BannedZone;
  targetPoint: GeoPoint;
  distanceMeters: number;
  openingLine: string;
  phoneStatusNote: string | null;
  strikeLevel: number;
};

type LockdownState = {
  zone: BannedZone;
  targetPoint: GeoPoint;
  mode: 'ignored' | 'post_call_breach';
  logId: string | null;
  strikeLevel: number;
  redialSecondsLeft: number | null;
  unlockDistanceMeters: number;
};

type LocationSource = 'pending' | 'gps' | 'ip' | 'manual' | 'demo';
type FocusTarget = GeoPoint & { zoom?: number };
type PlaceHit = { name: string; address: string; lat: number; lng: number };

const AI_EXAMPLES = [
  'Block all fast food restaurants',
  'Block all bars and clubs',
  'Block all betting shops'
];

const DEFAULT_CENTER: GeoPoint = { lat: 6.4281, lng: 3.4219 };

export default function GuardMapPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [zones, setZones] = useState<BannedZone[]>([]);
  const [loading, setLoading] = useState(true);

  const [position, setPosition] = useState<GeoPoint>(DEFAULT_CENTER);
  const [locationSource, setLocationSource] = useState<LocationSource>('pending');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [demoWalk, setDemoWalk] = useState(false);
  const [clickMode, setClickMode] = useState<'ban' | 'move'>('ban');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const [placeQuery, setPlaceQuery] = useState('');
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeHits, setPlaceHits] = useState<PlaceHit[]>([]);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBuilding, setAiBuilding] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [draftPoint, setDraftPoint] = useState<GeoPoint | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [radiusMeters, setRadiusMeters] = useState(200);
  const [savingZone, setSavingZone] = useState(false);
  const [focusPoint, setFocusPoint] = useState<FocusTarget | null>(null);

  const [activeModal, setActiveModal] = useState<ActiveModalState | null>(null);
  const [lockdown, setLockdown] = useState<LockdownState | null>(null);
  const [testLockZone, setTestLockZone] = useState<{ zone: BannedZone; targetPoint: GeoPoint } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const triggeringRef = useRef(false);
  const clearingRef = useRef(false);
  const hasGpsFixRef = useRef(false);
  const locationSourceRef = useRef<LocationSource>('pending');
  const mapCenterRef = useRef<GeoPoint>(DEFAULT_CENTER);
  const mapClickSeqRef = useRef(0);
  const nameEditedRef = useRef(false);
  locationSourceRef.current = locationSource;

  const loadAccountData = useCallback(async () => {
    try {
      const [profRes, zonesRes] = await Promise.all([fetch('/api/profile'), fetch('/api/zones')]);
      if (profRes.ok) {
        const pData = (await profRes.json()) as { profile: ProfileRow };
        setProfile(mapProfile(pData.profile));
      }
      if (zonesRes.ok) {
        const zData = (await zonesRes.json()) as { zones: ZoneRow[] };
        const mapped = zData.zones.map(mapZone);
        setZones(mapped);
        if (mapped[0] && locationSourceRef.current === 'pending') {
          setFocusPoint({ lat: mapped[0].lat, lng: mapped[0].lng, zoom: 15 });
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccountData();
    const syncProfileOnFocus = () => {
      if (document.visibilityState !== 'visible') return;
      void fetch('/api/profile')
        .then((r) => (r.ok ? r.json() : null))
        .then((pData: { profile?: ProfileRow } | null) => {
          if (pData?.profile) setProfile(mapProfile(pData.profile));
        })
        .catch(() => {});
    };
    window.addEventListener('focus', syncProfileOnFocus);
    document.addEventListener('visibilitychange', syncProfileOnFocus);
    return () => {
      window.removeEventListener('focus', syncProfileOnFocus);
      document.removeEventListener('visibilitychange', syncProfileOnFocus);
    };
  }, [loadAccountData]);

  const pauseLiveWatch = demoWalk || locationSource === 'manual';

  useEffect(() => {
    if (pauseLiveWatch) return;

    let cancelled = false;
    const stopWatch = watchBestBrowserLocation(
      (res) => {
        if (cancelled) return;
        const firstGps = !hasGpsFixRef.current;
        hasGpsFixRef.current = true;
        locationSourceRef.current = 'gps';
        setLocationSource('gps');
        setGpsAccuracy(res.accuracyMeters);
        setPosition(res.point);
        setGpsStatus(null);
        if (firstGps) {
          setFocusPoint({ lat: res.point.lat, lng: res.point.lng, zoom: 16 });
        }
      },
      (err) => {
        if (cancelled || hasGpsFixRef.current) return;
        setGpsStatus(err.message);
      }
    );

    const ipTimer = setTimeout(() => {
      if (cancelled || locationSourceRef.current !== 'pending') return;
      void fetch('/api/places/locate')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { ok?: boolean; lat?: number; lng?: number; label?: string } | null) => {
          if (cancelled || !data?.ok || typeof data.lat !== 'number' || typeof data.lng !== 'number') return;
          if (locationSourceRef.current !== 'pending') return;
          const approx = { lat: data.lat, lng: data.lng };
          locationSourceRef.current = 'ip';
          setLocationSource('ip');
          setPosition(approx);
          setFocusPoint({ ...approx, zoom: 13 });
          setGpsStatus((prev) => prev ?? `Approx area: ${data.label || 'network IP'}. Tap My location for GPS or Set pin.`);
        })
        .catch(() => {});
    }, 1000);

    return () => {
      cancelled = true;
      clearTimeout(ipTimer);
      stopWatch();
    };
  }, [pauseLiveWatch]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const cooldownMinutes = profile?.cooldownMinutes ?? 5;
  const warningBufferMeters = profile?.warningBufferMeters ?? 150;
  const openingTemplate = profile?.openingTemplate || DEFAULT_OPENING_TEMPLATE;

  const results = useMemo(
    () =>
      evaluateZones(position, zones, {
        cooldownMinutes,
        warningBufferMeters,
        nowMs
      }),
    [position, zones, cooldownMinutes, warningBufferMeters, nowMs]
  );

  const triggerCall = useCallback(
    async (
      zone: BannedZone,
      distanceMeters: number,
      matchedPlaceName?: string,
      options?: {
        strikeLevel?: number;
        targetPoint?: GeoPoint;
        customLine?: string;
        skipCooldown?: boolean;
      }
    ) => {
      if (triggeringRef.current) return;
      triggeringRef.current = true;

      const strikeLevel = options?.strikeLevel ?? 1;
      const targetPoint = options?.targetPoint ?? { lat: zone.lat, lng: zone.lng };
      const placeLabel = matchedPlaceName || zone.name;

      if (!options?.skipCooldown) {
        const timestamp = Date.now();
        setNowMs(timestamp);
        setZones((prev) =>
          prev.map((item) => (item.id === zone.id ? { ...item, lastTriggeredAt: timestamp } : item))
        );

        void fetch(`/api/zones/${zone.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ last_triggered_at: new Date(timestamp).toISOString() })
        });
      }

      const openingLine =
        options?.customLine ||
        (strikeLevel > 1
          ? `Strike ${strikeLevel}! You are STILL inside ${placeLabel}. Leave the perimeter right now to unlock your phone!`
          : buildOpeningLine(zone, openingTemplate, placeLabel));
      const initialNote = profile?.phoneNumber
        ? `Dialing ${profile.phoneNumber}…`
        : 'Add your phone number in Profile so Limit can ring your phone too.';

      setActiveModal({
        zone: { ...zone, name: placeLabel },
        targetPoint,
        distanceMeters,
        openingLine,
        phoneStatusNote: initialNote,
        strikeLevel
      });
      triggeringRef.current = false;

      if (!profile?.phoneNumber) return;

      try {
        const res = await fetch('/api/calls/trigger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoneId: zone.id,
            place: placeLabel,
            address: zone.address,
            distanceMeters,
            reason: zone.reason,
            openingLine
          })
        });
        const data = (await res.json()) as {
          ok?: boolean;
          provider?: string;
          providerCallId?: string;
          error?: string;
        };
        if (res.ok && data.ok) {
          const note = `Dialed ${profile.phoneNumber} — waiting for carrier ring…`;
          setActiveModal((prev) => (prev ? { ...prev, phoneStatusNote: note } : prev));
          setBanner(note);
          if (data.provider === 'twilio' && data.providerCallId) {
            void pollPhoneCallStatus(data.providerCallId, profile.phoneNumber, (liveMsg) => {
              setActiveModal((prev) => (prev ? { ...prev, phoneStatusNote: liveMsg } : prev));
              setBanner(liveMsg);
            });
          }
        } else if (data.error) {
          setActiveModal((prev) =>
            prev ? { ...prev, phoneStatusNote: data.error || null } : prev
          );
          setBanner(data.error);
        }
      } catch {
        setActiveModal((prev) =>
          prev
            ? {
                ...prev,
                phoneStatusNote: 'Could not reach your phone just now. Continuing in-app call.'
              }
            : prev
        );
      }
    },
    [openingTemplate, profile?.phoneNumber]
  );

  const reportOutcome = useCallback(
    async (payload: {
      outcome: 'walked_away' | 'ignored' | 'relapse';
      zone: BannedZone;
      distanceMeters: number;
      logId?: string | null;
      strikeLevel?: number;
      note?: string;
    }) => {
      try {
        const res = await fetch('/api/accountability/alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            outcome: payload.outcome,
            zoneId: payload.zone.id,
            place: payload.zone.name,
            reason: payload.zone.reason,
            distanceMeters: payload.distanceMeters,
            logId: payload.logId,
            strikeLevel: payload.strikeLevel ?? 1,
            note: payload.note
          })
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          profile?: ProfileRow;
          smsSent?: boolean;
          smsError?: string | null;
          whatsappUrl?: string | null;
        };
        if (data.profile) setProfile(mapProfile(data.profile));
        return data;
      } catch {
        return null;
      }
    },
    []
  );

  const stepAwayFromTarget = useCallback(
    (target: GeoPoint, minOutDistance: number) => {
      const current = haversineMeters(position, target);
      const stepMeters = Math.max(85, minOutDistance - current + 30);
      const rawLat = position.lat - target.lat;
      const rawLng = position.lng - target.lng;
      const isSameSpot = Math.hypot(rawLat, rawLng) < 1e-6;
      const dirLat = isSameSpot ? 0.7071 : rawLat / Math.hypot(rawLat, rawLng);
      const dirLng = isSameSpot ? 0.7071 : rawLng / Math.hypot(rawLat, rawLng);
      const cosLat = Math.max(0.2, Math.cos((target.lat * Math.PI) / 180));
      const farAway = {
        lat: position.lat + (dirLat * stepMeters) / 111_000,
        lng: position.lng + (dirLng * stepMeters) / (111_000 * cosLat)
      };
      locationSourceRef.current = 'demo';
      setLocationSource('demo');
      setPosition(farAway);
      setFocusPoint({ ...farAway, zoom: 16 });
    },
    [position]
  );

  const hasTrustedPosition =
    locationSource === 'gps' || locationSource === 'manual' || demoWalk;

  useEffect(() => {
    if (loading || activeModal || lockdown || !hasTrustedPosition) return;
    const candidate = findTriggerCandidate(results);
    if (!candidate) return;
    void triggerCall(candidate.zone, candidate.distanceMeters, candidate.matchedPlaceName, {
      targetPoint: candidate.matchedPoint ?? { lat: candidate.zone.lat, lng: candidate.zone.lng }
    });
  }, [loading, results, activeModal, lockdown, hasTrustedPosition, triggerCall]);

  // Auto-unlock lockdown the instant GPS/Demo/Manual pin moves outside the perimeter
  useEffect(() => {
    if (!lockdown || clearingRef.current) return;
    const liveDist = Math.round(haversineMeters(position, lockdown.targetPoint));
    if (liveDist <= lockdown.unlockDistanceMeters) return;

    clearingRef.current = true;
    const savedNaira = profile?.avgSpendNaira ?? 3500;
    const targetZone = lockdown.zone;
    const targetLogId = lockdown.logId;
    const strikeLevel = lockdown.strikeLevel;
    setLockdown(null);

    void reportOutcome({
      outcome: 'walked_away',
      zone: targetZone,
      distanceMeters: liveDist,
      logId: targetLogId,
      strikeLevel
    }).then(() => {
      clearingRef.current = false;
      setBanner(
        `Perimeter cleared (${formatDistance(liveDist)} away). Phone unlocked · Clean Escape logged (+₦${savedNaira.toLocaleString()} saved).`
      );
    });
  }, [position, lockdown, profile?.avgSpendNaira, reportOutcome]);

  // Lockdown Strike 2 countdown ticker + trigger
  const redialTick = lockdown && !activeModal ? lockdown.redialSecondsLeft : null;
  useEffect(() => {
    if (redialTick === null) return;
    if (redialTick > 0) {
      const id = setTimeout(() => {
        setLockdown((prev) =>
          prev && prev.redialSecondsLeft !== null && prev.redialSecondsLeft > 0
            ? { ...prev, redialSecondsLeft: prev.redialSecondsLeft - 1 }
            : prev
        );
      }, 1000);
      return () => clearTimeout(id);
    }

    if (!lockdown) return;
    const liveDist = Math.round(haversineMeters(position, lockdown.targetPoint));
    const snapZone = lockdown.zone;
    const snapTarget = lockdown.targetPoint;
    setLockdown((prev) => (prev ? { ...prev, strikeLevel: 2, redialSecondsLeft: null } : null));
    void triggerCall(snapZone, liveDist, snapZone.name, {
      strikeLevel: 2,
      targetPoint: snapTarget
    });
  }, [redialTick, lockdown, position, triggerCall]);

  const handleAiBlock = async (e?: React.FormEvent, overridePrompt?: string) => {
    if (e) e.preventDefault();
    const raw = (overridePrompt ?? aiPrompt).trim();
    if (!raw || aiBuilding) return;
    setAiBuilding(true);
    setBanner(null);
    const searchCenter = locationSource !== 'pending' ? position : mapCenterRef.current;
    try {
      const res = await fetch('/api/rules/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: raw,
          lat: searchCenter.lat,
          lng: searchCenter.lng
        })
      });
      const data = (await res.json()) as {
        zone?: ZoneRow;
        matchedCount?: number;
        closestDistance?: string | null;
        ruleType?: 'category' | 'place';
        error?: string;
      };
      if (!res.ok || !data.zone) {
        setBanner(data.error || 'Could not create that rule right now.');
        return;
      }
      const mapped = mapZone(data.zone);
      setZones((prev) => [mapped, ...prev]);
      const firstMatch = mapped.matchedPlaces[0];
      setFocusPoint(firstMatch ? { lat: firstMatch.lat, lng: firstMatch.lng } : { lat: mapped.lat, lng: mapped.lng });
      setAiPrompt('');
      setBanner(
        mapped.ruleType === 'category'
          ? `Added rule "${mapped.name}" (${data.matchedCount ?? mapped.matchedPlaces.length} nearby spots watched).`
          : `Blocked "${mapped.name}"${data.closestDistance ? ` (${data.closestDistance} away)` : ''}.`
      );
    } catch {
      setBanner('Could not create that rule right now.');
    } finally {
      setAiBuilding(false);
    }
  };

  const handleRefreshCategory = async (zoneId: string) => {
    setRefreshingId(zoneId);
    const searchCenter = locationSource !== 'pending' ? position : mapCenterRef.current;
    try {
      const res = await fetch('/api/rules/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refresh',
          zoneId,
          lat: searchCenter.lat,
          lng: searchCenter.lng
        })
      });
      const data = (await res.json()) as { zone?: ZoneRow; matchedCount?: number };
      if (res.ok && data.zone) {
        const updated = mapZone(data.zone);
        setZones((prev) => prev.map((z) => (z.id === zoneId ? updated : z)));
        setBanner(`Updated "${updated.name}" (${data.matchedCount ?? updated.matchedPlaces.length} nearby spots).`);
      }
    } finally {
      setRefreshingId(null);
    }
  };

  const handleMapClick = async (point: GeoPoint) => {
    if (clickMode === 'move') {
      setPosition(point);
      setGpsAccuracy(null);
      if (demoWalk) {
        locationSourceRef.current = 'demo';
        setLocationSource('demo');
      } else {
        locationSourceRef.current = 'manual';
        setLocationSource('manual');
        setClickMode('ban');
        setGpsStatus(null);
        setBanner('Your location pin updated manually. Tap My location anytime to switch back to GPS.');
      }
      return;
    }

    const seq = ++mapClickSeqRef.current;
    nameEditedRef.current = false;
    setDraftPoint(point);
    setName('');
    setDraftLabel('Looking up place…');

    try {
      const res = await fetch(`/api/places/reverse?lat=${point.lat}&lng=${point.lng}`);
      if (!res.ok || seq !== mapClickSeqRef.current) return;
      const data = (await res.json()) as { name?: string; address?: string };
      if (seq !== mapClickSeqRef.current) return;
      const resolvedName = data.name?.trim() || '';
      const resolvedAddress = data.address?.trim() || resolvedName;
      setDraftLabel(resolvedAddress);
      if (!nameEditedRef.current) {
        setName(resolvedName);
      }
    } catch {
      if (seq === mapClickSeqRef.current) {
        setDraftLabel('');
      }
    }
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPoint) return;
    const placeName = (name.trim() || draftLabel || 'Blocked Spot').trim();
    setSavingZone(true);
    try {
      const res = await fetch('/api/zones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: placeName,
          address: draftLabel || undefined,
          lat: draftPoint.lat,
          lng: draftPoint.lng,
          radius_meters: radiusMeters,
          reason: reason.trim() || undefined
        })
      });
      if (res.ok) {
        const data = (await res.json()) as { zone: ZoneRow };
        const mapped = mapZone(data.zone);
        setZones((prev) => [mapped, ...prev]);
        setFocusPoint({ lat: mapped.lat, lng: mapped.lng });
        setDraftPoint(null);
        setDraftLabel('');
        setName('');
        setReason('');
      }
    } finally {
      setSavingZone(false);
    }
  };

  const handleDeleteZone = async (id: string) => {
    const res = await fetch(`/api/zones/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setZones((prev) => prev.filter((z) => z.id !== id));
    }
  };

  const handleRecenter = async () => {
    setDemoWalk(false);
    setClickMode('ban');
    setLocating(true);
    setGpsStatus('Finding your GPS location…');
    try {
      const res = await getBestBrowserLocation();
      hasGpsFixRef.current = true;
      locationSourceRef.current = 'gps';
      setLocationSource('gps');
      setGpsAccuracy(res.accuracyMeters);
      setPosition(res.point);
      setFocusPoint({ ...res.point, zoom: 16 });
      setGpsStatus(null);
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'Could not lock your location.';
      setGpsStatus(msg);
    } finally {
      setLocating(false);
    }
  };

  const handlePlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = placeQuery.trim();
    if (q.length < 2 || searchingPlaces) return;
    setSearchingPlaces(true);
    try {
      const center = locationSource !== 'pending' ? position : mapCenterRef.current;
      const res = await fetch(
        `/api/places/search?q=${encodeURIComponent(q)}&lat=${center.lat}&lng=${center.lng}`
      );
      if (res.ok) {
        const data = (await res.json()) as { results?: PlaceHit[] };
        setPlaceHits(data.results ?? []);
      }
    } finally {
      setSearchingPlaces(false);
    }
  };

  const logInAppCall = async (
    zone: BannedZone,
    distanceMeters: number,
    openingLine: string,
    status: 'answered' | 'declined',
    strikeLevel = 1
  ): Promise<string | null> => {
    try {
      const res = await fetch('/api/calls/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          zone_id: zone.id,
          zone_name: zone.name,
          distance_meters: distanceMeters,
          channel: 'browser',
          status,
          outcome: status === 'declined' ? 'ignored' : 'pending',
          strike_level: strikeLevel,
          opening_line: openingLine,
          transcript: status === 'answered' ? [{ role: 'guard', text: openingLine }] : []
        })
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { log: { id: string } };
      return data.log.id;
    } catch {
      return null;
    }
  };

  const saveTranscript = (logId: string | null, transcript: TranscriptTurn[], excuse?: string) => {
    if (!logId) return;
    void fetch('/api/calls/log', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: logId, transcript, excuse })
    });
  };

  const closest = results[0] ?? null;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppNav />

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-4 px-4 pb-24 pt-4 sm:pb-6 md:grid-cols-[410px_minmax(0,1fr)]">
        <aside className="retro-chassis order-2 flex flex-col overflow-hidden md:order-1 md:max-h-[calc(100dvh-100px)]">
          <RetroWindowHeader title="Location Guard" />
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="crt-screen flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="pixel crt-muted m-0 text-[10px] font-semibold">
                  {hasTrustedPosition && closest?.zone.active && closest.status === 'breached'
                    ? 'Too close'
                    : 'Nearest spot'}
                </p>
                <span className="mono crt-muted text-[10px]">
                  ·{' '}
                  {locationSource === 'gps'
                    ? gpsAccuracy
                      ? `GPS ±${gpsAccuracy}m`
                      : 'GPS'
                    : locationSource === 'manual'
                      ? 'Manual pin'
                      : locationSource === 'demo'
                        ? 'Demo walk'
                        : locationSource === 'ip'
                          ? 'Approx IP'
                          : 'Locating…'}
                </span>
              </div>
              <p className="mono m-0 mt-1 truncate text-sm font-bold">
                {closest ? closest.matchedPlaceName || closest.zone.name : 'No spots yet'}
              </p>
            </div>
            <span className="pixel crt-amber shrink-0 text-sm font-bold">
              {closest && locationSource !== 'pending' ? formatDistance(closest.distanceMeters) : '-- m'}
            </span>
          </div>

          {profile && (
            <div className="retro-well flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
              <span className="mono font-bold text-ink">
                Streak: {profile.currentStreak} · Escapes: {profile.cleanEscapes}
              </span>
              <span className="pixel text-[var(--color-ok)]">
                ₦{(profile.cleanEscapes * profile.avgSpendNaira).toLocaleString()} saved
              </span>
            </div>
          )}

          <div className="flex flex-col gap-3 border border-ink bg-tile p-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-ink pb-2">
              <h1 className="m-0 text-sm font-bold text-ink">Block with AI</h1>
              <button
                type="button"
                className={`ui-btn min-h-8 px-3 text-xs ${
                  clickMode === 'ban' ? 'bg-ink crt-amber [box-shadow:var(--shadow-recessed)]' : ''
                }`}
                onClick={() => setClickMode('ban')}
              >
                <Crosshair className="h-3.5 w-3.5" />
                Tap map
              </button>
            </div>

            <form onSubmit={(e) => void handleAiBlock(e)} className="flex gap-2">
              <input
                className="ui-input"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder='e.g. "Block all fast food restaurants"'
              />
              <button
                type="submit"
                className="ui-btn ui-btn-primary h-10 shrink-0 px-3.5 text-xs"
                disabled={aiBuilding || !aiPrompt.trim()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {aiBuilding ? 'Blocking…' : 'Block'}
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {AI_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={aiBuilding}
                  onClick={() => void handleAiBlock(undefined, example)}
                  className="border border-ink bg-well px-2 py-1 text-[11px] font-semibold text-ink hover:bg-tile disabled:opacity-45"
                >
                  {example}
                </button>
              ))}
            </div>

            {draftPoint && (
              <form onSubmit={handleSaveZone} className="retro-well flex flex-col gap-3 p-3">
                <div className="flex items-center justify-between">
                  <span className="mono text-xs font-bold text-ink">New rule</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPoint(null);
                      setDraftLabel('');
                    }}
                    className="text-ink"
                    aria-label="Cancel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <input
                  className="ui-input"
                  value={name}
                  onChange={(e) => {
                    nameEditedRef.current = true;
                    setName(e.target.value);
                  }}
                  placeholder={draftLabel === 'Looking up place…' ? 'Looking up place…' : 'Place name'}
                  required
                />
                <input
                  className="ui-input"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why are you blocking it?"
                />

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-ink" htmlFor="guard-radius">
                    Call me within <span className="mono">{radiusMeters} m</span>
                  </label>
                  <input
                    id="guard-radius"
                    type="range"
                    min={25}
                    max={1500}
                    step={5}
                    value={radiusMeters}
                    onChange={(e) => setRadiusMeters(Number(e.target.value))}
                    className="accent-mint"
                  />
                </div>

                <button
                  type="submit"
                  className="ui-btn ui-btn-primary min-h-10 w-full text-xs"
                  disabled={savingZone}
                >
                  {savingZone ? 'Saving…' : 'Block this place'}
                </button>
              </form>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="m-0 text-sm font-bold text-ink">Blocked spots</h2>
              <span className="retro-tag mono">{results.length}</span>
            </div>

            {loading ? (
              <div className="border border-ink bg-tile p-4 text-xs font-medium text-muted">
                Loading your blocked spots…
              </div>
            ) : results.length === 0 ? (
              <div className="border border-ink bg-tile p-4 text-xs font-medium leading-relaxed text-muted">
                Describe what to block above (like &ldquo;Block all fast food restaurants&rdquo;) or tap anywhere on the map.
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-ink border border-ink bg-tile">
                {results.map(({ zone, distanceMeters, status, inCooldown, cooldownRemainingMs, matchedPlaceName, matchedPoint }) => (
                  <div
                    key={zone.id}
                    className={`flex flex-col gap-3 p-3.5 ${
                      zone.active && status === 'breached' ? 'bg-[var(--color-danger-soft)]' : ''
                    }`}
                  >
                    <div
                      className="flex cursor-pointer items-start justify-between gap-2"
                      onClick={() => setFocusPoint(matchedPoint ?? { lat: zone.lat, lng: zone.lng })}
                    >
                      <div className="min-w-0">
                        <p className="m-0 truncate text-[15px] font-bold text-ink">{zone.name}</p>
                        <p className="mono m-0 mt-0.5 text-xs font-medium text-muted">
                          {zone.ruleType === 'category'
                            ? `${formatDistance(distanceMeters)} from ${matchedPlaceName || 'nearest'} · ${zone.matchedPlaces.length} spots`
                            : `${formatDistance(distanceMeters)} away · ${zone.radiusMeters} m block`}
                        </p>
                      </div>
                      <span
                        className={`retro-tag shrink-0 ${
                          !zone.active
                            ? ''
                            : status === 'breached'
                              ? 'retro-tag-danger'
                              : status === 'approaching'
                                ? 'retro-tag-amber'
                                : 'retro-tag-ok'
                        }`}
                      >
                        <span
                          className={`retro-led ${
                            !zone.active
                              ? ''
                              : status === 'breached'
                                ? 'retro-led-danger'
                                : status === 'approaching'
                                  ? 'retro-led-amber'
                                  : 'retro-led-ok'
                          }`}
                          aria-hidden
                        />
                        {!zone.active
                          ? 'Paused'
                          : inCooldown
                            ? `Cooldown ${Math.ceil(cooldownRemainingMs / 60000)}m`
                            : status === 'breached'
                              ? 'Too close'
                              : status === 'approaching'
                                ? 'Getting close'
                                : 'Protected'}
                      </span>
                    </div>

                    {zone.reason && (
                      <p className="retro-well m-0 px-3 py-2 text-xs font-medium text-ink">
                        Why: {zone.reason}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="ui-btn ui-btn-primary min-h-9 px-3.5 text-xs"
                        onClick={() =>
                          void triggerCall(zone, distanceMeters, matchedPlaceName, {
                            targetPoint: matchedPoint ?? { lat: zone.lat, lng: zone.lng },
                            skipCooldown: true
                          })
                        }
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Test call
                      </button>

                      {zone.ruleType === 'category' && (
                        <button
                          type="button"
                          className="ui-btn min-h-9 px-3 text-xs"
                          disabled={refreshingId === zone.id}
                          onClick={() => void handleRefreshCategory(zone.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {refreshingId === zone.id ? 'Scanning…' : 'Scan nearby'}
                        </button>
                      )}

                      {demoWalk && (
                        <>
                          <button
                            type="button"
                            className="ui-btn min-h-9 px-3.5 text-xs"
                            onClick={() => {
                              const target = matchedPoint ?? { lat: zone.lat, lng: zone.lng };
                              const next = stepToward(position, target, 90);
                              setPosition(next);
                              setFocusPoint(next);
                            }}
                          >
                            <Footprints className="h-3.5 w-3.5" />
                            Walk closer
                          </button>
                          {status !== 'breached' && (
                            <button
                              type="button"
                              className="ui-btn min-h-9 px-3 text-xs"
                              onClick={() => {
                                const target = matchedPoint ?? { lat: zone.lat, lng: zone.lng };
                                const next = stepToward(
                                  position,
                                  target,
                                  Math.max(0, distanceMeters - Math.min(15, zone.radiusMeters - 5))
                                );
                                setZones((prev) =>
                                  prev.map((item) =>
                                    item.id === zone.id ? { ...item, lastTriggeredAt: null } : item
                                  )
                                );
                                setPosition(next);
                                setFocusPoint({ ...next, zoom: 17 });
                              }}
                            >
                              Step inside
                            </button>
                          )}
                          {inCooldown && (
                            <button
                              type="button"
                              className="ui-btn min-h-9 px-3 text-xs"
                              onClick={() => {
                                setZones((prev) =>
                                  prev.map((item) =>
                                    item.id === zone.id ? { ...item, lastTriggeredAt: null } : item
                                  )
                                );
                                void fetch(`/api/zones/${zone.id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ last_triggered_at: null })
                                });
                              }}
                            >
                              Reset cooldown
                            </button>
                          )}
                        </>
                      )}

                      {!profile?.strictMode && (
                        <HoldButton
                          variant="red"
                          holdDuration={1200}
                          className="h-9 min-w-28 rounded-none border border-ink px-3.5 text-xs font-semibold [box-shadow:var(--shadow-key)]"
                          holdingLabel="Keep holding…"
                          completeLabel="Removed"
                          onHoldComplete={() => void handleDeleteZone(zone.id)}
                        >
                          Hold to remove
                        </HoldButton>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-ink pt-3">
            <button
              type="button"
              className={`ui-btn min-h-9 px-3 text-xs ${
                demoWalk ? 'bg-ink crt-amber [box-shadow:var(--shadow-recessed)]' : ''
              }`}
              onClick={() => {
                setDemoWalk((prev) => {
                  const next = !prev;
                  setClickMode(next ? 'move' : 'ban');
                  locationSourceRef.current = next ? 'demo' : hasGpsFixRef.current ? 'gps' : 'ip';
                  setLocationSource(locationSourceRef.current);
                  if (next) {
                    setZones((zPrev) => zPrev.map((item) => ({ ...item, lastTriggeredAt: null })));
                  }
                  return next;
                });
              }}
            >
              <Footprints className="h-3.5 w-3.5" />
              {demoWalk ? 'Exit demo' : 'Demo walk'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={`ui-btn min-h-9 px-3 text-xs ${
                  !demoWalk && clickMode === 'move'
                    ? 'bg-ink crt-amber [box-shadow:var(--shadow-recessed)]'
                    : ''
                }`}
                onClick={() => {
                  setDemoWalk(false);
                  setClickMode((prev) => (prev === 'move' ? 'ban' : 'move'));
                }}
              >
                <MapPin className="h-3.5 w-3.5" />
                {!demoWalk && clickMode === 'move' ? 'Tap map now' : 'Set my pin'}
              </button>
              <button
                type="button"
                className="ui-btn min-h-9 px-3 text-xs"
                disabled={locating}
                onClick={() => void handleRecenter()}
              >
                <LocateFixed className="h-3.5 w-3.5" />
                {locating ? 'Locating…' : 'My location'}
              </button>
            </div>
          </div>
          </div>
        </aside>

        <section
          aria-label="Blocked spots map"
          className="retro-panel relative isolate z-0 order-1 flex h-[440px] flex-col overflow-hidden md:order-2 md:h-[calc(100dvh-100px)]"
        >
          <RetroWindowHeader title="Live map" />
          <div className="relative border-b-2 border-ink bg-well px-3 py-2">
            <form onSubmit={(e) => void handlePlaceSearch(e)} className="flex items-center gap-2">
              <input
                className="ui-input h-9 flex-1 text-xs"
                value={placeQuery}
                onChange={(e) => {
                  setPlaceQuery(e.target.value);
                  if (!e.target.value.trim()) setPlaceHits([]);
                }}
                placeholder="Jump to street, area, or spot (e.g. Ikeja, Opebi, Lekki)…"
              />
              <button
                type="submit"
                className="ui-btn h-9 shrink-0 px-3 text-xs"
                disabled={searchingPlaces || placeQuery.trim().length < 2}
              >
                <Search className="h-3.5 w-3.5" />
                {searchingPlaces ? 'Finding…' : 'Find'}
              </button>
            </form>
            {placeHits.length > 0 && (
              <div className="absolute inset-x-3 top-full z-[600] mt-1 divide-y divide-ink border-2 border-ink bg-tile [box-shadow:var(--shadow-hardware)]">
                {placeHits.map((hit, idx) => (
                  <div
                    key={`${hit.lat}-${hit.lng}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        setFocusPoint({ lat: hit.lat, lng: hit.lng, zoom: 16 });
                        setPlaceHits([]);
                      }}
                    >
                      <span className="block truncate font-bold text-ink">{hit.name}</span>
                      <span className="mono block truncate text-[11px] text-muted">{hit.address}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className="ui-btn min-h-7 px-2 text-[11px]"
                        onClick={() => {
                          locationSourceRef.current = 'manual';
                          setLocationSource('manual');
                          setGpsAccuracy(null);
                          setPosition({ lat: hit.lat, lng: hit.lng });
                          setFocusPoint({ lat: hit.lat, lng: hit.lng, zoom: 16 });
                          setGpsStatus(null);
                          setPlaceHits([]);
                          setBanner(`Your location set to ${hit.name}.`);
                        }}
                      >
                        I&apos;m here
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-primary min-h-7 px-2 text-[11px]"
                        onClick={() => {
                          setDraftPoint({ lat: hit.lat, lng: hit.lng });
                          setDraftLabel(hit.address);
                          setName(hit.name);
                          nameEditedRef.current = true;
                          setFocusPoint({ lat: hit.lat, lng: hit.lng, zoom: 17 });
                          setPlaceHits([]);
                        }}
                      >
                        Pin spot
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="relative flex-1 overflow-hidden">
          {(demoWalk || clickMode === 'move') && (
            <div className="pointer-events-auto absolute left-14 top-3 z-[500]">
              <button
                type="button"
                onClick={() => setClickMode(clickMode === 'move' ? 'ban' : 'move')}
                className="ui-btn min-h-8 px-3 text-xs"
              >
                {clickMode === 'move'
                  ? demoWalk
                    ? 'Demo walk: Tap map to move yourself'
                    : 'Tap anywhere on map to place your pin'
                  : 'Demo walk: Tap map to drop pin'}
              </button>
            </div>
          )}

          {(banner || gpsStatus) && (
            <div className="absolute inset-x-4 bottom-4 z-[500] flex flex-col gap-2">
              {banner && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-ink bg-tile px-4 py-2 text-xs font-semibold text-ink [box-shadow:var(--shadow-hardware)]">
                  <span className="min-w-0 flex-1">{banner}</span>
                  <div className="flex shrink-0 items-center gap-2">
                    {testLockZone && (
                      <button
                        type="button"
                        className="ui-btn ui-btn-danger min-h-8 px-3 text-xs"
                        onClick={() => {
                          const target = testLockZone.targetPoint;
                          const insidePt = { lat: target.lat + 0.00005, lng: target.lng + 0.00005 };
                          setDemoWalk(true);
                          locationSourceRef.current = 'demo';
                          setLocationSource('demo');
                          setPosition(insidePt);
                          setFocusPoint({ ...insidePt, zoom: 17 });
                          setLockdown({
                            zone: testLockZone.zone,
                            targetPoint: target,
                            mode: 'post_call_breach',
                            logId: null,
                            strikeLevel: 1,
                            redialSecondsLeft: 15,
                            unlockDistanceMeters: testLockZone.zone.radiusMeters + 15
                          });
                          setTestLockZone(null);
                          setBanner(null);
                        }}
                      >
                        Test lockdown here
                      </button>
                    )}
                    <button
                      type="button"
                      className="ui-btn min-h-8 px-3 text-xs"
                      onClick={() => {
                        setBanner(null);
                        setTestLockZone(null);
                      }}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
              {gpsStatus && (
                <div className="crt-screen flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium">
                  <span className="mono min-w-0 flex-1">{gpsStatus}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      className="crt-amber border border-[var(--color-crt-border)] bg-black/40 px-2.5 py-1 text-[11px] font-bold hover:bg-black/70"
                      onClick={() => void handleRecenter()}
                    >
                      Retry GPS
                    </button>
                    <button
                      type="button"
                      className="border border-[var(--color-crt-border)] bg-black/40 px-2.5 py-1 text-[11px] font-bold text-[var(--color-crt-text)] hover:bg-black/70"
                      onClick={() => {
                        setDemoWalk(false);
                        setClickMode('move');
                      }}
                    >
                      Set pin
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <MapBoard
            userPosition={position}
            locationSource={locationSource}
            accuracyMeters={gpsAccuracy}
            zones={zones}
            results={results}
            warningBufferMeters={warningBufferMeters}
            draftPoint={draftPoint}
            focusPoint={focusPoint}
            clickMode={clickMode}
            onMapClick={(pt) => void handleMapClick(pt)}
            onCenterChange={(pt) => {
              mapCenterRef.current = pt;
            }}
          />
          </div>
        </section>
      </main>

      {activeModal && (
        <IncomingCallModal
          zone={activeModal.zone}
          distanceMeters={activeModal.distanceMeters}
          openingLine={activeModal.openingLine}
          voiceAccent={profile?.voiceAccent || 'yoruba'}
          voiceGender={profile?.voiceGender || 'female'}
          phoneStatusNote={activeModal.phoneStatusNote}
          strikeLevel={activeModal.strikeLevel}
          onAnswered={() =>
            logInAppCall(
              activeModal.zone,
              activeModal.distanceMeters,
              activeModal.openingLine,
              'answered',
              activeModal.strikeLevel
            )
          }
          onDeclined={() => {
            const snappedZone = activeModal.zone;
            const snappedTarget = activeModal.targetPoint;
            const snappedDist = Math.round(haversineMeters(position, snappedTarget));
            const unlockAt = snappedZone.radiusMeters + 15;
            const strike = activeModal.strikeLevel;
            const opening = activeModal.openingLine;

            if (snappedDist <= unlockAt) {
              setLockdown({
                zone: snappedZone,
                targetPoint: snappedTarget,
                mode: 'ignored',
                logId: null,
                strikeLevel: strike,
                redialSecondsLeft: strike === 1 ? 15 : null,
                unlockDistanceMeters: unlockAt
              });
            } else {
              setTestLockZone({ zone: snappedZone, targetPoint: snappedTarget });
              setBanner(
                `You are ${formatDistance(snappedDist)} away from ${snappedZone.name}. Tap "Test lockdown here" to simulate staying inside.`
              );
            }

            void logInAppCall(snappedZone, snappedDist, opening, 'declined', strike).then(
              (logId) => {
                if (logId && snappedDist <= unlockAt) {
                  setLockdown((prev) => (prev ? { ...prev, logId } : prev));
                }
                if (strike > 1 && snappedDist <= unlockAt) {
                  void reportOutcome({
                    outcome: 'relapse',
                    zone: snappedZone,
                    distanceMeters: snappedDist,
                    logId,
                    strikeLevel: strike
                  }).then((alertRes) => {
                    if (alertRes?.smsSent) {
                      setBanner(`Strike ${strike} ignored — Relapse logged & buddy SMS sent.`);
                    }
                  });
                }
              }
            );
          }}
          onHangup={(logId) => {
            const snappedZone = activeModal.zone;
            const snappedTarget = activeModal.targetPoint;
            const snappedDist = Math.round(haversineMeters(position, snappedTarget));
            const unlockAt = snappedZone.radiusMeters + 15;
            const strike = activeModal.strikeLevel;
            if (snappedDist <= unlockAt) {
              setLockdown({
                zone: snappedZone,
                targetPoint: snappedTarget,
                mode: 'post_call_breach',
                logId,
                strikeLevel: strike,
                redialSecondsLeft: strike === 1 ? 15 : null,
                unlockDistanceMeters: unlockAt
              });
            } else {
              setTestLockZone({ zone: snappedZone, targetPoint: snappedTarget });
              setBanner(
                `Call ended (${formatDistance(snappedDist)} away from ${snappedZone.name}). Tap "Test lockdown here" to preview the perimeter lock.`
              );
            }
          }}
          onTranscriptUpdate={saveTranscript}
          onClose={() => setActiveModal(null)}
        />
      )}

      {lockdown && !activeModal && (
        <PerimeterLockdownOverlay
          zone={lockdown.zone}
          mode={lockdown.mode}
          distanceMeters={Math.round(haversineMeters(position, lockdown.targetPoint))}
          unlockDistanceMeters={lockdown.unlockDistanceMeters}
          strikeLevel={lockdown.strikeLevel}
          redialSecondsLeft={lockdown.redialSecondsLeft}
          buddyLabel={profile?.buddyName || profile?.buddyPhone || undefined}
          demoWalk={demoWalk || locationSource === 'manual'}
          onDemoStepAway={() =>
            stepAwayFromTarget(lockdown.targetPoint, lockdown.unlockDistanceMeters)
          }
          onTriggerRedialNow={() =>
            setLockdown((prev) => (prev ? { ...prev, redialSecondsLeft: 0 } : null))
          }
          onEmergencyBreak={async (excuse) => {
            const dist = Math.round(haversineMeters(position, lockdown.targetPoint));
            const res = await reportOutcome({
              outcome: 'relapse',
              zone: lockdown.zone,
              distanceMeters: dist,
              logId: lockdown.logId,
              strikeLevel: lockdown.strikeLevel,
              note: `Lock broken: ${excuse}`
            });
            setLockdown(null);
            setBanner(
              res?.smsSent
                ? `Lock broken · Relapse logged & buddy SMS sent to ${profile?.buddyName || profile?.buddyPhone}.`
                : 'Lock broken · Relapse logged to Caught Log and Clean Streak reset to 0.'
            );
          }}
        />
      )}
    </div>
  );
}
