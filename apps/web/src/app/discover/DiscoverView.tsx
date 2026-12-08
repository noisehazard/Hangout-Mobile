'use client';

import './discover.css';
import './evening.css';

import type { BBox, EventCard as SignedInCard } from '@hangout/shared';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { useSession } from '@/components/SessionProvider';
import { useRequireAuth } from '@/components/useRequireAuth';
import { api } from '@/lib/api';
import { reverseGeocode } from '@/lib/geocode';
import { bboxAround, DEFAULT_CENTER, type LatLng } from '@/lib/geo';

import { EventCard } from './EventCard';
import { MoreEvents } from './MoreEvents';
import type { MapView } from './EventMap';
import { type Filters, SearchPill } from './SearchPill';
import { useDiscover } from './useDiscover';

const EventMap = dynamic(() => import('./EventMap'), {
  ssr: false,
  loading: () => <div className="event-map event-map-loading" aria-hidden="true" />,
});

const DESKTOP_QUERY = '(min-width: 768px)';
const PLACE_ZOOM = 13;
const noopSubscribe = () => () => {};

function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DESKTOP_QUERY);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

/** The empty search slot the header renders; the pill is portalled into it on md+. */
function useHeaderSlot(): Element | null {
  return useSyncExternalStore(
    noopSubscribe,
    () => document.querySelector('[data-slot="search"]'),
    () => null,
  );
}

type Place = { center: LatLng; label: string };

function useMyHangouts(): SignedInCard[] {
  const { session } = useSession();
  const userId = session && !session.user.is_anonymous ? session.user.id : null;
  const [mine, setMine] = useState<{ userId: string; events: SignedInCard[] } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    api.myEvents().then(
      (r) => {
        const now = Date.now();
        if (live) setMine({ userId, events: r.events.filter((e) => Date.parse(e.endsAt) > now) });
      },
      () => {}, // the strip is optional; Discover itself still works
    );
    return () => {
      live = false;
    };
  }, [userId]);

  return mine && mine.userId === userId ? mine.events : [];
}

function SkeletonCards() {
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="discover-card discover-skeleton" aria-hidden="true">
          <div className="discover-card-media" />
          <div className="skeleton-line" />
          <div className="skeleton-line skeleton-line-short" />
        </div>
      ))}
    </>
  );
}

export function DiscoverView() {
  const router = useRouter();
  const requireAuth = useRequireAuth();
  const isDesktop = useIsDesktop();
  const headerSlot = useHeaderSlot();

  const [place, setPlace] = useState<Place>({ center: DEFAULT_CENTER, label: 'Chișinău' });
  const [view, setView] = useState<MapView>({ center: DEFAULT_CENTER, zoom: PLACE_ZOOM, key: 0 });
  const [filters, setFilters] = useState<Filters>({ window: 'any', vibe: null });
  const [followMap, setFollowMap] = useState(true);
  const [bbox, setBbox] = useState<BBox | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false); // phones: list or map
  // Picked by a pin click; highlighted until another pick or an empty-map click. Phones also show its card over the map.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const showMap = isDesktop || mapOpen;
  // The map reports its view; with no map on screen (phone list) the list shows the area around the place.
  const { events, truncated, loading, error, retry, searchArea, stale } = useDiscover({
    bbox: bbox ?? (showMap ? null : bboxAround(place.center)),
    window: filters.window,
    vibe: filters.vibe,
    followMap,
    placeKey: view.key,
  });
  const mine = useMyHangouts();

  const goTo = useCallback((next: Place) => {
    setPlace(next);
    setBbox(null); // until the map reports the new view (or, with no map, the area around the place)
    setView((v) => ({ center: next.center, zoom: PLACE_ZOOM, key: v.key + 1 }));
  }, []);

  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const center = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        goTo({ center, label: 'Near you' });
        void reverseGeocode(center.lat, center.lng, { zoom: 10 }).then((name) => {
          const short = name?.split(',')[0].trim();
          if (short) setPlace((p) => (p.center === center ? { ...p, label: short } : p));
        });
      },
      () => setLocating(false),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }, [goTo]);

  // Use the browser's location straight away only when the visitor already allowed it; otherwise the pill
  // offers "Use my current location" and the place search, and Chișinău is the default.
  useEffect(() => {
    let live = true;
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((status) => {
        if (live && status.state === 'granted') locate();
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [locate]);

  const selectFromMap = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (id && isDesktop) {
        document.getElementById(`card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    [isDesktop],
  );

  const createOne = () => requireAuth(() => router.push('/create'));

  const pill = (
    <SearchPill
      placeLabel={place.label}
      value={filters}
      onChange={setFilters}
      onPlace={(p) => goTo({ center: { lat: p.latitude, lng: p.longitude }, label: p.shortName })}
      onLocate={locate}
      locating={locating}
    />
  );

  const withFriends = events.filter((e) => 'friendsGoing' in e && e.friendsGoing > 0).length;
  const selected = selectedId ? events.find((e) => e.id === selectedId) : undefined;
  const firstLoad = loading && events.length === 0 && !error;

  const mapOverlay = (
    <>
      <div className="map-controls">
        <label className="map-chip map-follow">
          <input type="checkbox" checked={followMap} onChange={(e) => setFollowMap(e.target.checked)} />
          Search as I move the map
        </label>
        {!followMap && stale && (
          <button type="button" className="map-chip map-chip-action" onClick={searchArea}>
            Search this area
          </button>
        )}
        {truncated && <span className="map-chip map-chip-note">Zoom in to see more</span>}
        {loading && !firstLoad && <span className="map-chip map-chip-note">Updating…</span>}
      </div>
    </>
  );

  return (
    <main className="discover" data-map-open={mapOpen || undefined}>
      {headerSlot && isDesktop ? createPortal(pill, headerSlot) : <div className="discover-mobile-bar">{pill}</div>}

      <section className="discover-list" aria-label="Hangouts" hidden={!isDesktop && mapOpen}>
        {mine.length > 0 && (
          <div className="mine-strip">
            <h2 className="discover-heading">Your hangouts</h2>
            <div className="mine-scroller">
              {mine.map((e) => (
                <div key={e.id} className="mine-item">
                  <EventCard event={e} center={null} />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="discover-head">
          <h1 className="discover-title">
            {withFriends > 0
              ? `Your friends are going to ${withFriends} ${withFriends === 1 ? 'hangout' : 'hangouts'} here`
              : `What's on near ${place.label}`}
          </h1>
          {!firstLoad && !error && events.length > 0 && (
            <p className="discover-sub">
              {events.length} {events.length === 1 ? 'hangout' : 'hangouts'} in this area
              {truncated && <span className="discover-sub-note"> · Zoom in to see more</span>}
            </p>
          )}
        </div>

        {error ? (
          <div className="discover-state">
            <p className="discover-state-title">Couldn&apos;t load hangouts. Try again.</p>
            <button type="button" className="btn btn-small" onClick={retry}>
              Retry
            </button>
          </div>
        ) : !firstLoad && events.length === 0 ? (
          <div className="discover-state">
            <p className="discover-state-title">No hangouts here yet.</p>
            <p className="discover-state-text">Move the map, pick another time, or start one yourself.</p>
            <button type="button" className="btn btn-small" onClick={createOne}>
              + Create one
            </button>
          </div>
        ) : (
          <div className="discover-grid" data-loading={(loading && !firstLoad) || undefined}>
            {firstLoad ? (
              <SkeletonCards />
            ) : (
              events.map((e) => (
                <EventCard
                  key={e.id}
                  event={e}
                  center={place.center}
                  highlighted={e.id === hoveredId || e.id === selectedId}
                  anchor
                  onHover={setHoveredId}
                />
              ))
            )}
          </div>
        )}

        <MoreEvents center={place.center} filters={filters} />
      </section>

      {showMap && (
        <section className="discover-map" aria-label="Map">
          <EventMap
            events={events}
            view={view}
            hoveredId={hoveredId}
            selectedId={selectedId}
            onHover={setHoveredId}
            onSelect={selectFromMap}
            onBounds={setBbox}
          />
          {mapOverlay}
          {!isDesktop && selected && (
            <div className="map-selected">
              <button
                type="button"
                className="map-selected-close"
                aria-label="Close"
                onClick={() => setSelectedId(null)}
              >
                ×
              </button>
              <EventCard event={selected} center={place.center} />
            </div>
          )}
        </section>
      )}

      {!isDesktop && (
        <button
          type="button"
          className="map-toggle"
          onClick={() => {
            setMapOpen((v) => !v);
            setSelectedId(null);
          }}
        >
          {mapOpen ? (
            'List'
          ) : (
            'Map'
          )}
        </button>
      )}
    </main>
  );
}
