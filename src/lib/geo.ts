import {
  DEFAULT_OPENING_TEMPLATE,
  type BannedZone,
  type GeoPoint,
  type ProximityResult,
  type ProximityStatus
} from '../types/location.ts';

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_METERS * c;
}

export function getCooldownRemainingMs(
  lastTriggeredAt: number | null,
  cooldownMinutes: number,
  nowMs = Date.now()
): number {
  if (!lastTriggeredAt || cooldownMinutes <= 0) return 0;
  const expiresAt = lastTriggeredAt + cooldownMinutes * 60_000;
  return Math.max(0, expiresAt - nowMs);
}

/**
 * Evaluates distance and status for all zones (including multi-location AI category rules), sorted closest-first.
 */
export function evaluateZones(
  position: GeoPoint,
  zones: BannedZone[],
  options: { cooldownMinutes?: number; warningBufferMeters?: number; nowMs?: number } = {}
): ProximityResult[] {
  const cooldownMinutes = options.cooldownMinutes ?? 5;
  const warningBufferMeters = options.warningBufferMeters ?? 150;
  const nowMs = options.nowMs ?? Date.now();

  return zones
    .map((zone): ProximityResult => {
      const candidates: Array<{ name: string; lat: number; lng: number }> =
        zone.ruleType === 'category' && zone.matchedPlaces && zone.matchedPlaces.length > 0
          ? zone.matchedPlaces
          : [{ name: zone.name, lat: zone.lat, lng: zone.lng }];

      let closest = candidates[0];
      let distanceMeters = Math.round(haversineMeters(position, { lat: closest.lat, lng: closest.lng }));

      for (let i = 1; i < candidates.length; i++) {
        const candidate = candidates[i];
        const d = Math.round(haversineMeters(position, { lat: candidate.lat, lng: candidate.lng }));
        if (d < distanceMeters) {
          distanceMeters = d;
          closest = candidate;
        }
      }

      const cooldownRemainingMs = getCooldownRemainingMs(zone.lastTriggeredAt, cooldownMinutes, nowMs);
      let status: ProximityStatus = 'safe';
      if (zone.active) {
        if (distanceMeters <= zone.radiusMeters) {
          status = 'breached';
        } else if (distanceMeters <= zone.radiusMeters + warningBufferMeters) {
          status = 'approaching';
        }
      }

      return {
        zone,
        distanceMeters,
        status,
        inCooldown: cooldownRemainingMs > 0,
        cooldownRemainingMs,
        matchedPlaceName: closest.name,
        matchedPoint: { lat: closest.lat, lng: closest.lng }
      };
    })
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export function findTriggerCandidate(results: ProximityResult[]): ProximityResult | null {
  return results.find((item) => item.zone.active && item.status === 'breached' && !item.inCooldown) ?? null;
}

export function buildOpeningLine(
  zone: Pick<BannedZone, 'name' | 'customOpeningLine'>,
  template?: string,
  matchedPlaceName?: string
): string {
  const raw = (zone.customOpeningLine?.trim() || template?.trim() || DEFAULT_OPENING_TEMPLATE).trim();
  const place = (matchedPlaceName?.trim() || zone.name.trim() || 'that banned spot').trim();
  if (raw.includes('{place}')) {
    return raw.replaceAll('{place}', place);
  }
  return `${raw} ${place}`;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '--';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Moves a simulated user coordinate toward a target coordinate by `stepMeters`.
 */
export function stepToward(from: GeoPoint, to: GeoPoint, stepMeters: number): GeoPoint {
  const dist = haversineMeters(from, to);
  if (dist <= stepMeters || dist === 0) {
    return { lat: to.lat, lng: to.lng };
  }
  const ratio = stepMeters / dist;
  return {
    lat: from.lat + (to.lat - from.lat) * ratio,
    lng: from.lng + (to.lng - from.lng) * ratio
  };
}
