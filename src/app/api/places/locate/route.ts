import { NextRequest } from 'next/server';

export const runtime = 'nodejs';

function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.')) {
    return true;
  }
  const match = ip.match(/^172\.(\d+)\./);
  if (match) {
    const second = Number(match[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80');
}

export async function GET(request: NextRequest) {
  const vLat = Number(request.headers.get('x-vercel-ip-latitude'));
  const vLng = Number(request.headers.get('x-vercel-ip-longitude'));
  if (Number.isFinite(vLat) && Number.isFinite(vLng) && (vLat !== 0 || vLng !== 0)) {
    const city = request.headers.get('x-vercel-ip-city') || '';
    const country = request.headers.get('x-vercel-ip-country') || '';
    return Response.json({
      ok: true,
      lat: vLat,
      lng: vLng,
      label: [decodeURIComponent(city), country].filter(Boolean).join(', ') || 'Approximate city'
    });
  }

  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '';
  const targetIp = forwarded && !isPrivateIp(forwarded) ? forwarded : '';

  try {
    const ipWhoUrl = targetIp
      ? `https://ipwho.is/${encodeURIComponent(targetIp)}`
      : 'https://ipwho.is/';
    const res = await fetch(ipWhoUrl, {
      signal: AbortSignal.timeout(3000),
      headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
    });
    if (res.ok) {
      const json = (await res.json()) as {
        success?: boolean;
        latitude?: number;
        longitude?: number;
        city?: string;
        country?: string;
      };
      if (json.success !== false && typeof json.latitude === 'number' && typeof json.longitude === 'number') {
        return Response.json({
          ok: true,
          lat: json.latitude,
          lng: json.longitude,
          label: [json.city, json.country].filter(Boolean).join(', ') || 'Approximate city'
        });
      }
    }
  } catch {
    // Try secondary GeoIP provider
  }

  try {
    const ipApiUrl = targetIp
      ? `https://ipapi.co/${encodeURIComponent(targetIp)}/json/`
      : 'https://ipapi.co/json/';
    const res = await fetch(ipApiUrl, {
      signal: AbortSignal.timeout(3000),
      headers: { 'User-Agent': 'LimitAccountabilityApp/1.0' }
    });
    if (res.ok) {
      const json = (await res.json()) as {
        latitude?: number;
        longitude?: number;
        city?: string;
        country_name?: string;
      };
      if (typeof json.latitude === 'number' && typeof json.longitude === 'number') {
        return Response.json({
          ok: true,
          lat: json.latitude,
          lng: json.longitude,
          label: [json.city, json.country_name].filter(Boolean).join(', ') || 'Approximate city'
        });
      }
    }
  } catch {
    // Graceful fallback when offline
  }

  return Response.json({ ok: false });
}
