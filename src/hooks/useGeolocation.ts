'use client';

import { useCallback, useEffect, useState } from 'react';
import type { GeoPoint } from '@/types/location';

export type TrackingMode = 'sim' | 'live';

// Default starting point (Victoria Island / Lagos) until GPS resolves or user moves pin
const DEFAULT_SIM_POINT: GeoPoint = { lat: 6.4281, lng: 3.4219 };

export function useGeolocation() {
  const [mode, setMode] = useState<TrackingMode>('sim');
  const [livePosition, setLivePosition] = useState<GeoPoint | null>(null);
  const [simPosition, setSimPosition] = useState<GeoPoint>(DEFAULT_SIM_POINT);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      if (mode === 'live') {
        setGeoError('Geolocation is not supported in this browser.');
      }
      return;
    }

    if (mode !== 'live') {
      setGeoError(null);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLivePosition(next);
        setSimPosition(next);
        setAccuracyMeters(Math.round(pos.coords.accuracy));
        setGeoError(null);
      },
      (err) => {
        setGeoError(err.message || 'Location permission denied.');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [mode]);

  const locateOnce = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGeoError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLivePosition(next);
        setSimPosition(next);
        setAccuracyMeters(Math.round(pos.coords.accuracy));
        setGeoError(null);
      },
      (err) => {
        setGeoError(err.message || 'Could not fetch current position.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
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
