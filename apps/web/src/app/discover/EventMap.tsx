'use client';

// Browser-only: loaded through next/dynamic with ssr:false from DiscoverView, so Leaflet (which touches `window`
// on import) and its CSS never reach a server component.
import 'leaflet/dist/leaflet.css';
import 'react-leaflet-cluster/dist/assets/MarkerCluster.css';

import type { BBox } from '@hangout/shared';
import L from 'leaflet';
// Loads the MarkerCluster typings into the leaflet namespace (react-leaflet-cluster imports the plugin itself).
import type {} from 'leaflet.markercluster';
import { useEffect, useMemo } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';

import { isLive, pinTimeLabel } from '@/lib/event-time';
import { type LatLng, normalizeBounds } from '@/lib/geo';
import { vibeStyle } from '@/lib/vibe-style';

import type { DiscoverEvent } from './useDiscover';

export type MapView = { center: LatLng; zoom: number; /** Changes when the map should move there. */ key: number };

type Props = {
  events: DiscoverEvent[];
  view: MapView;
  hoveredId: string | null;
  /** Set by a pin click; stays highlighted until another pick or a click on empty map. */
  selectedId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  onBounds: (bbox: BBox) => void;
};

function reportBounds(map: L.Map, onBounds: (b: BBox) => void) {
  const b = map.getBounds();
  onBounds(normalizeBounds({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }));
}

function MapSync({ view, onBounds, onSelect }: Pick<Props, 'view' | 'onBounds' | 'onSelect'>) {
  const map = useMap();
  // Marker clicks don't bubble to the map, so a map click is a click on empty map.
  useMapEvents({ moveend: () => reportBounds(map, onBounds), click: () => onSelect(null) });

  useEffect(() => {
    reportBounds(map, onBounds);
    // Only once on mount; later reports come from moveend.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    if (view.key === 0) return; // the initial view is the MapContainer's own
    map.flyTo([view.center.lat, view.center.lng], view.zoom, { duration: 0.8 });
    // Move only when asked (key), not when the parent re-renders with an equal view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, view.key]);

  return null;
}

function pinIcon(event: DiscoverEvent, active: boolean): L.DivIcon {
  const { emoji } = vibeStyle(event.vibe);
  const live = isLive(event.startsAt, event.endsAt);
  const cls = ['event-pin', active && 'is-active', live && 'is-live'].filter(Boolean).join(' ');
  return L.divIcon({
    className: 'event-pin-anchor',
    iconSize: [0, 0],
    html: `<div class="${cls}"><span class="event-pin-emoji">${emoji}</span>${pinTimeLabel(event.startsAt, event.endsAt)}</div>`,
  });
}

function clusterIcon(cluster: L.MarkerCluster): L.DivIcon {
  return L.divIcon({
    className: 'event-pin-anchor',
    iconSize: [0, 0],
    html: `<div class="event-cluster">${cluster.getChildCount()}</div>`,
  });
}

function EventPin({ event, active, onHover, onSelect }: { event: DiscoverEvent; active: boolean } & Pick<Props, 'onHover' | 'onSelect'>) {
  // Rebuilt only when the highlight or the event changes, not on every parent render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const icon = useMemo(() => pinIcon(event, active), [event.id, event.vibe, event.startsAt, event.endsAt, active]);
  return (
    <Marker
      position={[event.latitude, event.longitude]}
      icon={icon}
      title={event.title}
      zIndexOffset={active ? 1000 : 0}
      eventHandlers={{
        click: () => onSelect(event.id),
        mouseover: () => onHover(event.id),
        mouseout: () => onHover(null),
      }}
    />
  );
}

export default function EventMap({ events, view, hoveredId, selectedId, onHover, onSelect, onBounds }: Props) {
  return (
    <MapContainer
      center={[view.center.lat, view.center.lng]}
      zoom={view.zoom}
      minZoom={2}
      className="event-map"
      zoomControl
      worldCopyJump
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <MapSync view={view} onBounds={onBounds} onSelect={onSelect} />
      <MarkerClusterGroup
        maxClusterRadius={55}
        showCoverageOnHover={false}
        iconCreateFunction={clusterIcon}
        chunkedLoading
      >
        {events.map((e) => (
          <EventPin key={e.id} event={e} active={e.id === hoveredId || e.id === selectedId} onHover={onHover} onSelect={onSelect} />
        ))}
      </MarkerClusterGroup>
    </MapContainer>
  );
}
