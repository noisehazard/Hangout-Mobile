'use client';

// Browser-only: loaded through next/dynamic with ssr:false from DiscoverView, so Leaflet (which touches `window`
// on import) and its CSS never reach a server component.
import 'leaflet/dist/leaflet.css';
import 'react-leaflet-cluster/dist/assets/MarkerCluster.css';

import type { BBox } from '@hangout/shared';
import L from 'leaflet';
// Loads the MarkerCluster typings into the leaflet namespace (react-leaflet-cluster imports the plugin itself).
import type {} from 'leaflet.markercluster';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';

import { flyerParts, isLive, pinTimeLabel } from '@/lib/event-time';
import { type LatLng, normalizeBounds } from '@/lib/geo';

import { clusterRows } from './cluster-rows';
import { clusterCover, clusterHtml, friendsOf, pinHtml } from './pin-html';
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

/**
 * How far right of the map's middle a place should sit so the floating list (md+) doesn't hide it: half the
 * list's width plus its gap. 0 on phones.
 */
function panelShift(map: L.Map): number {
  const el = map.getContainer();
  if (el.clientWidth < 768) return 0;
  // Matches evening.css: --panel-w is min(440px, 42vw) and --panel-gap 20px.
  return (Math.min(440, window.innerWidth * 0.42) + 20) / 2;
}

/** The map centre that shows `at` in the middle of the area the list doesn't cover. */
function shiftedCenter(map: L.Map, at: LatLng, zoom: number): L.LatLng {
  const p = map.project([at.lat, at.lng], zoom).subtract([panelShift(map), 0]);
  return map.unproject(p, zoom);
}

function MapSync({ view, onBounds, onSelect }: Pick<Props, 'view' | 'onBounds' | 'onSelect'>) {
  const map = useMap();
  // Marker clicks don't bubble to the map, so a map click is a click on empty map.
  useMapEvents({ moveend: () => reportBounds(map, onBounds), click: () => onSelect(null) });

  useEffect(() => {
    const shift = panelShift(map);
    if (shift) map.setView(shiftedCenter(map, view.center, view.zoom), view.zoom, { animate: false });
    reportBounds(map, onBounds);
    // Only once on mount; later reports come from moveend.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    if (view.key === 0) return; // the initial view is the MapContainer's own
    map.flyTo(shiftedCenter(map, view.center, view.zoom), view.zoom, { duration: 0.8 });
    // Move only when asked (key), not when the parent re-renders with an equal view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, view.key]);

  return null;
}

const pinMarkup = (event: DiscoverEvent, pop: boolean) =>
  pinHtml(event, pinTimeLabel(event.startsAt, event.endsAt), isLive(event.startsAt, event.endsAt), pop);

/**
 * A pin's icon. Leaflet builds a new element from it each time the pin goes on the map (clusters re-form on every
 * zoom, pan and refetch), so whether it pops is decided then: only if the hangout hasn't been on screen yet.
 */
class PinIcon extends L.DivIcon {
  constructor(
    private readonly event: DiscoverEvent,
    private readonly shown: Set<string>,
  ) {
    super({ className: 'event-pin-anchor', iconSize: [0, 0] });
  }

  override createIcon(oldIcon?: HTMLElement): HTMLElement {
    this.options.html = pinMarkup(this.event, !this.shown.has(this.event.id));
    this.shown.add(this.event.id);
    return super.createIcon(oldIcon);
  }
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

function EventPin({
  event,
  active,
  shown,
  onHover,
  onSelect,
}: { event: DiscoverEvent; active: boolean; /** Hangouts already on screen once (pin or cluster). */ shown: Set<string> } & Pick<
  Props,
  'onHover' | 'onSelect'
>) {
  const marker = useRef<L.Marker | null>(null);
  // Rebuilt only when what the pin shows changes; the highlight is a class, so it doesn't rebuild.
  const friends = friendsOf(event);
  const icon = useMemo(
    () => new PinIcon(event, shown),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [event.id, event.title, event.photoUrl, event.source?.imageUrl, event.startsAt, event.endsAt, event.goingCount, friends],
  );
  useEffect(() => {
    marker.current?.getElement()?.querySelector('.glow-pin')?.classList.toggle('is-active', active);
  }, [active, icon]);
  return (
    <Marker
      ref={(m) => {
        marker.current = m;
        if (m) pinEvent.set(m, event.id);
      }}
      position={[event.latitude, event.longitude]}
      icon={icon}
      title={event.title}
      zIndexOffset={active ? 1000 : 0}
      eventHandlers={{
        add: (e) => (e.target as L.Marker).getElement()?.querySelector('.glow-pin')?.classList.toggle('is-active', active),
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
  // markercluster keeps the first iconCreateFunction, so it reads the current events through a ref. Set during
  // render: the pins (children) add their markers, and clusters build icons, before this component's effects run.
  const byIdRef = useRef(byId);
  // eslint-disable-next-line react-hooks/refs
  byIdRef.current = byId;
  // Every hangout pops in once, the first time it's on screen, as a pin or inside a cluster; zooming, panning
  // and refetching re-form clusters and rebuild pins without popping them again.
  const [shown] = useState(() => new Set<string>()); // one Set for the map's life, filled as hangouts show
  const clusterIcon = useCallback(
    (cluster: L.MarkerCluster): L.DivIcon => {
      const children = cluster.getAllChildMarkers().flatMap((m) => {
        const id = pinEvent.get(m);
        const e = id ? byIdRef.current.get(id) : undefined;
        return e ? [e] : [];
      });
      const pop = children.some((e) => !shown.has(e.id));
      for (const e of children) shown.add(e.id);
      return L.divIcon({
        className: 'event-pin-anchor',
        iconSize: [0, 0],
        html: clusterHtml(clusterCover(children), cluster.getChildCount(), pop),
      });
    },
    [shown],
  );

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
          <EventPin
            key={e.id}
            event={e}
            active={e.id === hoveredId || e.id === selectedId}
            shown={shown}
            onHover={onHover}
            onSelect={onSelect}
          />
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
        className="glow-tiles"
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <MapSync view={view} onBounds={onBounds} onSelect={onSelect} />
      <Pins events={events} hoveredId={hoveredId} selectedId={selectedId} onHover={onHover} onSelect={onSelect} />
    </MapContainer>
  );
}
