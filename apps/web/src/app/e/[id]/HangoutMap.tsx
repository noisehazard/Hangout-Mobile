'use client';

// Browser-only: loaded through next/dynamic with ssr:false (Leaflet touches `window` on import), like Discover's map.
import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { useMemo } from 'react';
import { Circle, MapContainer, Marker, TileLayer } from 'react-leaflet';

import { vibeStyle } from '@/lib/vibe-style';

type Props = { latitude: number; longitude: number; approximate: boolean; vibe: string | null };

// The database fuzzes an approximate point by up to ±0.003° (about 330 m) each way (0006_location_privacy.sql),
// so a circle of this radius around the fuzzed point always covers the real spot.
const AREA_RADIUS_M = 500;

/** The hangout page's small map: a pin at the exact spot, or a shaded area around a fuzzed point. */
export default function HangoutMap({ latitude, longitude, approximate, vibe }: Props) {
  const style = vibeStyle(vibe);
  const icon = useMemo(
    () =>
      L.divIcon({
        className: 'hangout-pin-anchor',
        iconSize: [0, 0],
        html: `<div class="hangout-pin" style="--vibe:${style.color}">${style.emoji}</div>`,
      }),
    [style.color, style.emoji],
  );

  return (
    <MapContainer
      center={[latitude, longitude]}
      zoom={approximate ? 14 : 15}
      className="hangout-map"
      scrollWheelZoom={false}
      zoomControl
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      {approximate ? (
        <Circle
          center={[latitude, longitude]}
          radius={AREA_RADIUS_M}
          pathOptions={{ color: style.color, fillColor: style.color, fillOpacity: 0.18, weight: 2 }}
        />
      ) : (
        <Marker position={[latitude, longitude]} icon={icon} keyboard={false} />
      )}
    </MapContainer>
  );
}
