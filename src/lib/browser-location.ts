import type { GeoPoint } from '@/types/location';

export type BrowserLocationResult = {
  point: GeoPoint;
  accuracyMeters: number | null;
};

export type BrowserLocationError = {
  code: 'UNSUPPORTED' | 'INSECURE_CONTEXT' | 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'TIMEOUT';
  message: string;
};

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function checkGeolocationSupport(): BrowserLocationError | null {
  if (typeof window === 'undefined' || !('geolocation' in navigator)) {
    return {
      code: 'UNSUPPORTED',
      message: 'This browser does not support GPS location. Use map search or tap to set your location.'
    };
  }
  if (!window.isSecureContext && !isLocalHostname(window.location.hostname)) {
    return {
      code: 'INSECURE_CONTEXT',
      message:
        'Mobile browsers block GPS over non-HTTPS links. Open the HTTPS site (e.g. Vercel) or tap the map to set your spot.'
    };
  }
  return null;
}

function mapPositionError(err: GeolocationPositionError): BrowserLocationError {
  if (err.code === 1) {
    return {
      code: 'PERMISSION_DENIED',
      message:
        'Location access is blocked. Allow Location in your browser site settings, then tap Retry GPS.'
    };
  }
  if (err.code === 2) {
    return {
      code: 'UNAVAILABLE',
      message:
        'Device location could not be determined (turn on Windows/phone Location Services or move near a window).'
    };
  }
  return {
    code: 'TIMEOUT',
    message: 'GPS took too long to lock. Tap Retry GPS or set your pin manually on the map.'
  };
}

function getCurrentPositionOnce(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

/**
 * Fetches browser geolocation, trying high accuracy first and automatically
 * falling back to Wi-Fi / network accuracy on desktop or indoor timeouts.
 */
export async function getBestBrowserLocation(): Promise<BrowserLocationResult> {
  const unsupported = checkGeolocationSupport();
  if (unsupported) throw unsupported;

  try {
    const pos = await getCurrentPositionOnce({
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 7000
    });
    return {
      point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
      accuracyMeters: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null
    };
  } catch (err) {
    const geoErr = err as GeolocationPositionError;
    if (geoErr?.code === 1) {
      throw mapPositionError(geoErr);
    }
  }

  try {
    const pos = await getCurrentPositionOnce({
      enableHighAccuracy: false,
      maximumAge: 120_000,
      timeout: 12_000
    });
    return {
      point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
      accuracyMeters: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null
    };
  } catch (err) {
    throw mapPositionError(err as GeolocationPositionError);
  }
}

/**
 * Watches browser geolocation continuously, seamlessly downgrading to network
 * accuracy if high-accuracy GPS times out or is unavailable.
 */
export function watchBestBrowserLocation(
  onFix: (result: BrowserLocationResult) => void,
  onError: (error: BrowserLocationError) => void
): () => void {
  const unsupported = checkGeolocationSupport();
  if (unsupported) {
    onError(unsupported);
    return () => {};
  }

  let disposed = false;
  let highAccuracy = true;
  let watchId: number | null = null;

  const startWatch = (useHighAccuracy: boolean) => {
    if (disposed) return;
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (disposed) return;
        onFix({
          point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null
        });
      },
      (err) => {
        if (disposed) return;
        if (err.code === 1) {
          onError(mapPositionError(err));
          return;
        }
        if (useHighAccuracy) {
          highAccuracy = false;
          startWatch(false);
          return;
        }
        onError(mapPositionError(err));
      },
      useHighAccuracy
        ? { enableHighAccuracy: true, maximumAge: 5000, timeout: 10_000 }
        : { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 }
    );
  };

  void getBestBrowserLocation()
    .then((res) => {
      if (!disposed) onFix(res);
    })
    .catch((err: BrowserLocationError) => {
      if (!disposed && err?.code === 'PERMISSION_DENIED') {
        onError(err);
      }
    });

  startWatch(highAccuracy);

  return () => {
    disposed = true;
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
    }
  };
}
