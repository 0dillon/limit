'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { BannedZone, GeoPoint, ProximityResult } from '@/types/location';
import { formatDistance } from '@/lib/geo';

type MapBoardProps = {
  userPosition: GeoPoint;
  zones: BannedZone[];
  results: ProximityResult[];
  warningBufferMeters: number;
  draftPoint: GeoPoint | null;
  focusPoint: GeoPoint | null;
  clickMode: 'ban' | 'move';
  onMapClick: (point: GeoPoint) => void;
  onCenterChange?: (point: GeoPoint) => void;
};

export default function MapBoard({
  userPosition,
  zones,
  results,
  warningBufferMeters,
  draftPoint,
  focusPoint,
  clickMode,
  onMapClick,
  onCenterChange
}: MapBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);
  const onCenterRef = useRef(onCenterChange);
  onClickRef.current = onMapClick;
  onCenterRef.current = onCenterChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [userPosition.lat, userPosition.lng],
      zoom: 15,
      zoomControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      onClickRef.current({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      onCenterRef.current?.({ lat: c.lat, lng: c.lng });
    });

    mapRef.current = map;
    layerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getContainer().style.cursor = clickMode === 'ban' ? 'crosshair' : 'pointer';
  }, [clickMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint) return;
    map.flyTo([focusPoint.lat, focusPoint.lng], Math.max(map.getZoom(), 15), { duration: 0.5 });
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
          html: `<div style="width:14px;height:14px;border-radius:999px;background:${color};border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.45);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        });
        L.marker([point.lat, point.lng], { icon: zonePin }).bindPopup(popupLabel).addTo(group);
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

    const userIcon = L.divIcon({
      className: 'limit-user-pin',
      html: `<div style="width:18px;height:18px;border-radius:999px;background:#3b82f6;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(59,130,246,0.35);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });
    L.marker([userPosition.lat, userPosition.lng], { icon: userIcon })
      .bindTooltip('You', { direction: 'top', offset: [0, -10] })
      .addTo(group);
  }, [zones, results, warningBufferMeters, draftPoint, userPosition]);

  return <div ref={containerRef} className="map-canvas" aria-label="Banned locations map" />;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
