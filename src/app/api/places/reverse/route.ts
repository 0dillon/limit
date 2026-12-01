import { NextRequest } from 'next/server';
import { haversineMeters } from '@/lib/geo';

export const runtime = 'nodejs';

type OverpassElement = {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const lat = Number(searchParams.get('lat'));
  const lng = Number(searchParams.get('lng'));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return Response.json({ error: 'Valid lat and lng required' }, { status: 400 });
  }

  // 1. Check Overpass (with mirror fallback) for any named POI within 80m sorted closest-first
  const query = `[out:json][timeout:4];(node["name"]["amenity"](around:80,${lat},${lng});way["name"]["amenity"](around:80,${lat},${lng});node["name"]["shop"](around:80,${lat},${lng});way["name"]["shop"](around:80,${lat},${lng});node["name"]["leisure"](around:80,${lat},${lng});node["name"]["office"](around:80,${lat},${lng});node["name"]["tourism"](around:80,${lat},${lng}););out center 10;`;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const overpassRes = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(4000),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'LimitAccountabilityApp/1.0'
        },
        body: `data=${encodeURIComponent(query)}`
      });
      if (!overpassRes.ok) continue;
      if (!(overpassRes.headers.get('content-type') || '').includes('json')) continue;
      const json = (await overpassRes.json()) as { elements?: OverpassElement[] };
      const ranked = (json.elements ?? [])
        .map((el) => {
          const pLat = el.lat ?? el.center?.lat;
          const pLng = el.lon ?? el.center?.lon;
          const label = el.tags?.name?.trim();
          if (typeof pLat !== 'number' || typeof pLng !== 'number' || !label) return null;
          return {
            name: label,
            address: [el.tags?.['addr:street'], el.tags?.['addr:suburb'] || el.tags?.['addr:city']]
              .filter(Boolean)
              .join(', '),
            dist: haversineMeters({ lat, lng }, { lat: pLat, lng: pLng })
          };
        })
        .filter((x): x is { name: string; address: string; dist: number } => Boolean(x))
        .sort((a, b) => a.dist - b.dist);

      if (ranked[0]) {
        return Response.json({ name: ranked[0].name, address: ranked[0].address || ranked[0].name });
      }
      break;
    } catch {
      // Try mirror
    }
  }

  // 2. Query Photon reverse + Nominatim zoom=18 in parallel
  try {
    const [photonRes, nomRes] = await Promise.all([
      fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&radius=0.1&limit=5`, {
        signal: AbortSignal.timeout(4000),
        headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
      }).catch(() => null),
      fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`,
        {
          signal: AbortSignal.timeout(4000),
          headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
        }
      ).catch(() => null)
    ]);

    if (photonRes?.ok) {
      const pJson = (await photonRes.json()) as {
        features?: Array<{
          properties?: { name?: string; osm_key?: string; street?: string; city?: string };
        }>;
      };
      const venue = (pJson.features ?? []).find(
        (f) => f.properties?.name && f.properties?.osm_key !== 'highway'
      );
      if (venue?.properties?.name) {
        return Response.json({
          name: venue.properties.name,
          address: [venue.properties.street, venue.properties.city].filter(Boolean).join(', ') || venue.properties.name
        });
      }
    }

    if (nomRes?.ok) {
      const data = (await nomRes.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const poiName =
        data.name?.trim() ||
        data.address?.amenity ||
        data.address?.shop ||
        data.address?.leisure ||
        data.address?.building ||
        data.address?.road ||
        data.display_name?.split(',')[0]?.trim() ||
        '';
      return Response.json({
        name: poiName,
        address: data.display_name || poiName
      });
    }
  } catch {
    // Optional
  }

  return Response.json({ name: '', address: '' });
}
