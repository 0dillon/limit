'use client';

import { useCallback, useEffect, useState } from 'react';
import { getBestBrowserLocation, watchBestBrowserLocation } from '@/lib/browser-location';
import type { GeoPoint } from '@/types/location';

export type TrackingMode = 'sim' | 'live';

const DEFAULT_SIM_POINT: GeoPoint = { lat: 6.4281, lng: 3.4219 };

export function useGeolocation() {
  const [mode, setMode] = useState<TrackingMode>('sim');
  const [livePosition, setLivePosition] = useState<GeoPoint | null>(null);
  const [simPosition, setSimPosition] = useState<GeoPoint>(DEFAULT_SIM_POINT);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'live') {
      setGeoError(null);
      return;
    }

    return watchBestBrowserLocation(
      (res) => {
        setLivePosition(res.point);
        setSimPosition(res.point);
        setAccuracyMeters(res.accuracyMeters);
        setGeoError(null);
      },
      (err) => {
        setGeoError(err.message);
      }
    );
  }, [mode]);

  const locateOnce = useCallback(async () => {
    setGeoError(null);
    try {
      const res = await getBestBrowserLocation();
      setLivePosition(res.point);
      setSimPosition(res.point);
      setAccuracyMeters(res.accuracyMeters);
      setGeoError(null);
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'Could not fetch current position.';
      setGeoError(msg);
    }
  }, []);

  const position = mode === 'live' ? livePosition ?? simPosition : simPosition;

  return {
    mode,
    setMode,
    position,
    hasLiveFix: livePosition !== null,
    accuracyMeters,
    geoError,
    setSimPosition,
    locateOnce
  };
}
