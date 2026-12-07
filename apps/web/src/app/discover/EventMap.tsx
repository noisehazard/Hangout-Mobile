'use client';

// Browser-only: loaded through next/dynamic with ssr:false from DiscoverView, so Leaflet (which touches `window`
// on import) and its CSS never reach a server component.
import 'leaflet/dist/leaflet.css';
import 'react-leaflet-cluster/dist/assets/MarkerCluster.css';

import type { BBox } from '@hangout/shared';
import L from 'leaflet';
// Loads the MarkerCluster typings into the leaflet namespace (react-leaflet-cluster imports the plugin itself).
import type {} from 'leaflet.markercluster';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';

import { flyerParts, isLive, pinTimeLabel } from '@/lib/event-time';
import { type LatLng, normalizeBounds } from '@/lib/geo';

import { clusterRows } from './cluster-rows';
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
  const live = isLive(event.startsAt, event.endsAt);
  const cls = ['event-pin', active && 'is-active', live && 'is-live'].filter(Boolean).join(' ');
  return L.divIcon({
    className: 'event-pin-anchor',
    iconSize: [0, 0],
    html: `<div class="${cls}">${pinTimeLabel(event.startsAt, event.endsAt)}</div>`,
  });
}

function clusterIcon(cluster: L.MarkerCluster): L.DivIcon {
  return L.divIcon({
    className: 'event-pin-anchor',
    iconSize: [0, 0],
    html: `<div class="event-cluster">${cluster.getChildCount()}</div>`,
  });
}

/** Which event each pin shows, so a cluster can list its events (markercluster hands back markers). */
const pinEvent = new WeakMap<L.Marker, string>();

/** A mouse or trackpad (hover works); false on phones and tablets, where a tap opens the list. */
function canHover(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

type ClusterList = {
  at: L.LatLng;
  ids: string[];
  bounds: L.LatLngBounds;
  /** Zooming in would split it (false when every event is at one spot or the map is fully zoomed in). */
  canZoom: boolean;
  /** Opened by a click or tap: stays until closed. A hover list closes when the pointer leaves. */
  pinned: boolean;
};

function ClusterPopup({
  list,
  byId,
  onPick,
  onHover,
  onClose,
  onPointer,
}: {
  list: ClusterList;
  byId: Map<string, DiscoverEvent>;
  onPick: (id: string) => void;
  onHover: (id: string | null) => void;
  onClose: () => void;
  /** The pointer entered (true) or left (false) the list: keeps a hover list open while it's inside. */
  onPointer: (inside: boolean) => void;
}) {
  const map = useMap();
  // Rows whose event left the results (the map moved, a filter changed) drop out; none left, no list.
  const { rows, more } = clusterRows(list.ids, byId);
  if (rows.length === 0) return null;
  return (
    <Popup
      position={list.at}
      className="cluster-popup"
      offset={[0, -16]}
      closeButton={list.pinned}
      autoPan={list.pinned}
      eventHandlers={{ remove: onClose }}
    >
      <div
        className="cluster-list"
        onMouseEnter={() => onPointer(true)}
        onMouseLeave={() => {
          onHover(null);
          onPointer(false);
        }}
      >
        <p className="cluster-list-head">
          {rows.length + more} {rows.length + more === 1 ? 'hangout' : 'hangouts'} here
        </p>
        <ul>
          {rows.map((e) => {
            const when = isLive(e.startsAt, e.endsAt) ? { day: 'Now', time: '' } : flyerParts(e.startsAt);
            return (
              <li key={e.id}>
                <button
                  type="button"
                  className="cluster-list-row"
                  onClick={() => onPick(e.id)}
                  onMouseEnter={() => onHover(e.id)}
                  onFocus={() => onHover(e.id)}
                >
                  <span className="cluster-list-when">
                    {when.day}
                    {when.time && <span> · {when.time}</span>}
                  </span>
                  <span className="cluster-list-title">{e.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {(more > 0 || list.canZoom) && (
          <div className="cluster-list-foot">
            {more > 0 && <span>{more} more</span>}
            {list.canZoom && (
              <button
                type="button"
                className="cluster-list-zoom"
                onClick={() => {
                  onClose();
                  map.flyToBounds(list.bounds, { padding: [48, 48], duration: 0.6 });
                }}
              >
                Zoom in
              </button>
            )}
          </div>
        )}
      </div>
    </Popup>
  );
}

function EventPin({ event, active, onHover, onSelect }: { event: DiscoverEvent; active: boolean } & Pick<Props, 'onHover' | 'onSelect'>) {
  // Rebuilt only when the highlight or the event changes, not on every parent render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const icon = useMemo(() => pinIcon(event, active), [event.id, event.vibe, event.startsAt, event.endsAt, active]);
  return (
    <Marker
      ref={(m) => {
        if (m) pinEvent.set(m, event.id);
      }}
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

/** markercluster's cluster events carry the cluster as `layer`. */
const clusterOf = (e: L.LeafletMouseEvent) => (e as L.LeafletMouseEvent & { layer: L.MarkerCluster }).layer;

/** The cluster group plus its list pop-up (needs the map, so it lives inside MapContainer). */
function Pins({ events, hoveredId, selectedId, onHover, onSelect }: Omit<Props, 'view' | 'onBounds'>) {
  const map = useMap();
  const [list, setList] = useState<ClusterList | null>(null);
  const [hover] = useState(canHover);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const closeSoon = () => {
    cancelClose();
    // Long enough to move from the bubble into the list.
    closeTimer.current = setTimeout(() => setList((l) => (l && !l.pinned ? null : l)), 250);
  };
  useEffect(() => cancelClose, []);

  const listFor = (cluster: L.MarkerCluster, pinned: boolean): ClusterList => {
    const bounds = cluster.getBounds();
    const oneSpot = bounds.getNorthEast().equals(bounds.getSouthWest());
    return {
      at: cluster.getLatLng(),
      ids: cluster.getAllChildMarkers().flatMap((m) => pinEvent.get(m) ?? []),
      bounds,
      canZoom: !oneSpot && map.getZoom() < map.getMaxZoom(),
      pinned,
    };
  };

  return (
    <>
      <MarkerClusterGroup
        maxClusterRadius={55}
        showCoverageOnHover={false}
        iconCreateFunction={clusterIcon}
        chunkedLoading
        // On a phone a tap opens the list (with "Zoom in"); with a mouse a click still zooms.
        zoomToBoundsOnClick={hover}
        // Events at one spot are listed instead of fanned out.
        spiderfyOnMaxZoom={false}
        // The library binds these once, as clustermouseover / clustermouseout / clusterclick; they
        // only use stable values (the map, state setters, the timer ref).
        onMouseOver={(e) => {
          if (!hover) return;
          cancelClose();
          const cluster = clusterOf(e);
          setList((l) => (l?.pinned ? l : listFor(cluster, false)));
        }}
        onMouseOut={() => {
          if (hover) closeSoon();
        }}
        onClick={(e) => {
          const next = listFor(clusterOf(e), true);
          // With a mouse the click zooms in when it can; the list is pinned only when it can't.
          if (hover && next.canZoom) {
            setList(null);
            return;
          }
          cancelClose();
          setList(next);
        }}
      >
        {events.map((e) => (
          <EventPin key={e.id} event={e} active={e.id === hoveredId || e.id === selectedId} onHover={onHover} onSelect={onSelect} />
        ))}
      </MarkerClusterGroup>
      {list && (
        <ClusterPopup
          list={list}
          byId={byId}
          onHover={onHover}
          onClose={() => setList(null)}
          onPointer={(inside) => (inside ? cancelClose() : closeSoon())}
          onPick={(id) => {
            setList(null);
            onHover(null);
            onSelect(id);
          }}
        />
      )}
    </>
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
      <Pins events={events} hoveredId={hoveredId} selectedId={selectedId} onHover={onHover} onSelect={onSelect} />
    </MapContainer>
  );
}
