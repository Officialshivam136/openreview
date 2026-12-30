'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { PlaceSummary } from '@openreview/shared';
import { PRICE_BAND_LABELS } from '@openreview/shared';

interface PlacesMapProps {
  places: PlaceSummary[];
  heightClass?: string;
  selectedId?: string;
  onSelectPlace?: (place: PlaceSummary) => void;
}

const CATEGORY_COLORS: Record<PlaceSummary['category'], string> = {
  cafe: '#B8472A',
  restaurant: '#1E6B52',
  street_food: '#C57F1E',
  attraction: '#3D5A80',
};

export default function PlacesMap({
  places,
  heightClass = 'h-[480px]',
  selectedId,
  onSelectPlace,
}: PlacesMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initialLat = places[0]?.lat ?? 12.9719;
    const initialLng = places[0]?.lng ?? 77.6412;
    const map = L.map(containerRef.current, {
      center: [initialLat, initialLng],
      zoom: places.length === 1 ? 17 : 15,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (places.length === 0) return;

    const bounds: L.LatLngExpression[] = [];
    for (const place of places) {
      const color = CATEGORY_COLORS[place.category];
      const isSelected = place.id === selectedId;
      const marker = L.circleMarker([place.lat, place.lng], {
        radius: isSelected ? 10 : 7,
        fillColor: color,
        color: '#FFFFFF',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.92,
      });

      const distanceLine =
        place.distanceMeters !== null ? `<div style="font-size:11px;color:#635A4E">${place.distanceMeters} m away</div>` : '';
      const popupHtml = `
        <div style="min-width:170px;line-height:1.35">
          <strong style="font-size:13px;color:#1F1B16">${escapeHtml(place.name)}</strong>
          <div style="font-size:11px;color:#635A4E;margin-top:2px">
            ${escapeHtml(place.locality)} · ${PRICE_BAND_LABELS[place.priceBand]}
          </div>
          ${distanceLine}
          <a href="/places/${encodeURIComponent(place.slug)}"
             style="display:inline-block;margin-top:6px;font-size:12px;color:#B8472A;font-weight:600;text-decoration:none">
            Open details →
          </a>
        </div>
      `;
      marker.bindPopup(popupHtml);
      if (onSelectPlace) {
        marker.on('click', () => onSelectPlace(place));
      }
      marker.addTo(layer);
      bounds.push([place.lat, place.lng]);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 17);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds as L.LatLngBoundsExpression, { padding: [36, 36], maxZoom: 16 });
    }
  }, [places, selectedId, onSelectPlace]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} border border-stoneLine rounded-xl bg-stoneLine/30`}
      role="region"
      aria-label="Map of nearby venues"
    />
  );
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
