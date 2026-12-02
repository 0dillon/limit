import { NextRequest } from 'next/server';
import { queryArcGis } from '@/lib/ai-rule-blocker';

export const runtime = 'nodejs';

export type PlaceSearchHit = {
  name: string;
  address: string;
  lat: number;
  lng: number;
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get('q') || '').trim();
  const lat = Number(searchParams.get('lat'));
  const lng = Number(searchParams.get('lng'));
  const hasBias = Number.isFinite(lat) && Number.isFinite(lng);

  if (query.length < 2) {
    return Response.json({ results: [] });
  }

  const hits: PlaceSearchHit[] = [];
  const seen = new Set<string>();
  const pushHit = (hit: PlaceSearchHit) => {
    const key = `${hit.name.toLowerCase()}@${hit.lat.toFixed(3)},${hit.lng.toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push(hit);
  };

  const arcHits = await queryArcGis(query, hasBias ? { lat, lng } : undefined, 5);
  for (const h of arcHits) {
    pushHit(h);
  }

  try {
    const photonParams = new URLSearchParams({
      q: query,
      limit: '6',
      lang: 'en'
    });
    if (hasBias) {
      photonParams.set('lat', String(lat));
      photonParams.set('lon', String(lng));
    }

    const res = await fetch(`https://photon.komoot.io/api/?${photonParams.toString()}`, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
    });
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            city?: string;
            state?: string;
            country?: string;
          };
        }>;
      };
      for (const f of json.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const p = f.properties ?? {};
        const name = (p.name || p.street || p.city || query).trim();
        const address = [p.street, p.city, p.state, p.country]
          .filter((v): v is string => Boolean(v && v !== name))
          .join(', ');
        pushHit({
          name,
          address: address || name,
          lat: coords[1],
          lng: coords[0]
        });
      }
    }
  } catch {
    // Fallback to Nominatim below
  }

  if (hits.length === 0) {
    try {
      const nomParams = new URLSearchParams({
        format: 'jsonv2',
        q: query,
        limit: '5'
      });
      if (hasBias) {
        const delta = 0.25;
        nomParams.set('viewbox', `${lng - delta},${lat + delta},${lng + delta},${lat - delta}`);
      }
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${nomParams.toString()}`, {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
      });
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          display_name?: string;
          lat?: string;
          lon?: string;
        }>;
        for (const row of rows) {
          const rLat = Number(row.lat);
          const rLng = Number(row.lon);
          if (!Number.isFinite(rLat) || !Number.isFinite(rLng)) continue;
          const parts = (row.display_name || '').split(',').map((s) => s.trim());
          hits.push({
            name: parts[0] || query,
            address: parts.slice(1, 4).join(', ') || row.display_name || query,
            lat: rLat,
            lng: rLng
          });
        }
      }
    } catch {
      // Return whatever we gathered
    }
  }

  return Response.json({ results: hits.slice(0, 5) });
}
