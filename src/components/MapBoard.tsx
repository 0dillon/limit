'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { BannedZone, GeoPoint, ProximityResult } from '@/types/location';
import { formatDistance } from '@/lib/geo';

type FocusTarget = GeoPoint & { zoom?: number };

type MapBoardProps = {
  userPosition: GeoPoint;
  locationSource?: 'pending' | 'gps' | 'ip' | 'manual' | 'demo';
  accuracyMeters?: number | null;
  zones: BannedZone[];
  results: ProximityResult[];
  warningBufferMeters: number;
  draftPoint: GeoPoint | null;
  focusPoint: FocusTarget | null;
  clickMode: 'ban' | 'move';
  onMapClick: (point: GeoPoint) => void;
  onCenterChange?: (point: GeoPoint) => void;
};

export default function MapBoard({
  userPosition,
  locationSource = 'gps',
  accuracyMeters = null,
  zones,
  results,
  warningBufferMeters,
  draftPoint,
  focusPoint,
  clickMode,
  onMapClick,
  onCenterChange
}: MapBoardProps) {
  const [mapStyle, setMapStyle] = useState<'streets' | 'satellite'>('streets');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const tilesRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);
  const onCenterRef = useRef(onCenterChange);
  onClickRef.current = onMapClick;
  onCenterRef.current = onCenterChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [userPosition.lat, userPosition.lng],
      zoom: 16,
      maxZoom: 19,
      zoomControl: true
    });

    const tileGroup = L.layerGroup().addTo(map);
    const markerGroup = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      onClickRef.current({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      onCenterRef.current?.({ lat: c.lat, lng: c.lng });
    });

    mapRef.current = map;
    tilesRef.current = tileGroup;
    layerRef.current = markerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tilesRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const tileGroup = tilesRef.current;
    if (!tileGroup) return;
    tileGroup.clearLayers();

    if (mapStyle === 'satellite') {
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: '&copy; Esri',
          maxZoom: 19
        }
      ).addTo(tileGroup);
      L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19 }
      ).addTo(tileGroup);
      L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19 }
      ).addTo(tileGroup);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }).addTo(tileGroup);
    }
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getContainer().style.cursor = clickMode === 'ban' ? 'crosshair' : 'pointer';
  }, [clickMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint) return;
    const targetZoom = focusPoint.zoom ?? Math.max(map.getZoom(), 16);
    map.flyTo([focusPoint.lat, focusPoint.lng], targetZoom, { duration: 0.45 });
  }, [focusPoint]);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();

    const statusById = new Map(results.map((r) => [r.zone.id, r]));

    for (const zone of zones) {
      const result = statusById.get(zone.id);
      const isBreached = result?.status === 'breached';
      const isApproaching = result?.status === 'approaching';
      const color = !zone.active ? '#64748b' : isBreached ? '#ef4444' : isApproaching ? '#f59e0b' : '#ef4444';

      const targets =
        zone.ruleType === 'category' && zone.matchedPlaces && zone.matchedPlaces.length > 0
          ? zone.matchedPlaces
          : [{ name: zone.name, lat: zone.lat, lng: zone.lng }];

      for (const point of targets) {
        if (zone.active && warningBufferMeters > 0) {
          L.circle([point.lat, point.lng], {
            radius: zone.radiusMeters + warningBufferMeters,
            color: '#f59e0b',
            weight: 1.5,
            dashArray: '5 6',
            fillOpacity: 0.04
          }).addTo(group);
        }

        const popupLabel =
          zone.ruleType === 'category'
            ? `<strong>${escapeHtml(point.name)}</strong><br/>Rule: ${escapeHtml(zone.name)} (${zone.radiusMeters} m)`
            : `<strong>${escapeHtml(zone.name)}</strong><br/>Ban radius: ${zone.radiusMeters} m${
                result ? `<br/>Distance: ${formatDistance(result.distanceMeters)}` : ''
              }`;

        L.circle([point.lat, point.lng], {
          radius: zone.radiusMeters,
          color,
          weight: isBreached ? 3 : 2,
          fillColor: color,
          fillOpacity: !zone.active ? 0.08 : isBreached ? 0.3 : 0.16
        })
          .bindPopup(popupLabel)
          .addTo(group);

        const zonePin = L.divIcon({
          className: 'limit-zone-pin',
          html: `<div style="width:14px;height:14px;border-radius:999px;background:${color};border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.5);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        });
        L.marker([point.lat, point.lng], { icon: zonePin })
          .bindTooltip(point.name, { direction: 'top', offset: [0, -8] })
          .bindPopup(popupLabel)
          .addTo(group);
      }
    }

    if (draftPoint) {
      const draftIcon = L.divIcon({
        className: 'limit-draft-pin',
        html: `<div style="width:16px;height:16px;border-radius:999px;background:#ef4444;border:3px solid #fef08a;box-shadow:0 2px 6px rgba(0,0,0,0.5);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8]
      });
      L.marker([draftPoint.lat, draftPoint.lng], { icon: draftIcon }).addTo(group);
    }

    if (locationSource !== 'pending') {
      if (locationSource === 'gps' && accuracyMeters && accuracyMeters > 10 && accuracyMeters <= 600) {
        L.circle([userPosition.lat, userPosition.lng], {
          radius: accuracyMeters,
          color: '#2563eb',
          weight: 1,
          dashArray: '4 4',
          fillColor: '#3b82f6',
          fillOpacity: 0.08
        }).addTo(group);
      }

      const labelBySource: Record<string, string> = {
        gps: accuracyMeters ? `You (±${accuracyMeters} m)` : 'You (GPS)',
        ip: 'Approx city area',
        manual: 'You (manual pin)',
        demo: 'You (demo walk)'
      };
      const isApprox = locationSource === 'ip';
      const userIcon = L.divIcon({
        className: 'limit-user-pin',
        html: `<div style="width:18px;height:18px;border-radius:999px;background:${isApprox ? '#64748b' : '#2563eb'};border:3px solid #ffffff;box-shadow:0 0 0 4px ${isApprox ? 'rgba(100,116,139,0.28)' : 'rgba(37,99,235,0.35)'};"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      L.marker([userPosition.lat, userPosition.lng], { icon: userIcon })
        .bindTooltip(labelBySource[locationSource] || 'You', { direction: 'top', offset: [0, -10] })
        .addTo(group);
    }
  }, [zones, results, warningBufferMeters, draftPoint, userPosition, locationSource, accuracyMeters]);

  return (
    <div className="relative h-full w-full">
      <div className="absolute right-3 top-3 z-[500] inline-flex border-2 border-ink bg-tile [box-shadow:var(--shadow-hardware)]">
        <button
          type="button"
          onClick={() => setMapStyle('streets')}
          className={`px-2.5 py-1 text-xs font-bold ${
            mapStyle === 'streets' ? 'bg-ink crt-amber' : 'bg-tile text-ink hover:bg-well'
          }`}
        >
          Streets
        </button>
        <button
          type="button"
          onClick={() => setMapStyle('satellite')}
          className={`border-l-2 border-ink px-2.5 py-1 text-xs font-bold ${
            mapStyle === 'satellite' ? 'bg-ink crt-amber' : 'bg-tile text-ink hover:bg-well'
          }`}
        >
          Satellite
        </button>
      </div>
      <div ref={containerRef} className="map-canvas" aria-label="Banned locations map" />
    </div>
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
