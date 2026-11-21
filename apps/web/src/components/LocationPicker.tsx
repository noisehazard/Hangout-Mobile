'use client';

// Browser-only: loaded through next/dynamic with ssr:false from EventForm, so Leaflet (which touches `window` on
// import) and its CSS never reach a server component. Same OSM tiles as Discover and the hangout page.
import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';

import { type PlaceResult, reverseGeocode, searchPlaces } from '@/lib/geocode';
import { vibeStyle } from '@/lib/vibe-style';

export type PickedLocation = { latitude: number; longitude: number; locationName: string | null };

type Props = {
  value: PickedLocation;
  onChange: (next: PickedLocation) => void;
  /** Colours the pin like the hangout's own map pin. */
  vibe: string | null;
};

/** EventInputSchema caps locationName at 200; Nominatim's display names can run longer. */
const NAME_MAX = 200;
const clampName = (name: string | null) => (name && name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name);

type SearchState = { status: 'idle' | 'searching' | 'error' } | { status: 'done'; places: PlaceResult[] };

/** Flies to the pin when `flyKey` changes (a search pick or "my location"), not on drags, which already moved it. */
function FlyTo({ lat, lng, flyKey }: { lat: number; lng: number; flyKey: number }) {
  const map = useMap();
  useEffect(() => {
    if (flyKey === 0) return;
    map.flyTo([lat, lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
    // Move only when asked (flyKey), not on every pin change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, flyKey]);
  return null;
}

/** A click on the map drops the pin there. */
function ClickToDrop({ onDrop }: { onDrop: (latlng: L.LatLng) => void }) {
  useMapEvents({ click: (e) => onDrop(e.latlng) });
  return null;
}

/**
 * Where the hangout is: a place search (on Enter or the Search button only; Nominatim forbids autocomplete), a
 * draggable pin, and a click-to-drop map. Dropping or dragging the pin looks up the address once it lands.
 */
export default function LocationPicker({ value, onChange, vibe }: Props) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const [lookingUp, setLookingUp] = useState(false);
  const [locating, setLocating] = useState(false);
  const [flyKey, setFlyKey] = useState(0);
  const searchCtrl = useRef<AbortController | null>(null);
  const reverseCtrl = useRef<AbortController | null>(null);
  const q = query.trim();

  useEffect(
    () => () => {
      searchCtrl.current?.abort();
      reverseCtrl.current?.abort();
    },
    [],
  );

  const style = vibeStyle(vibe);
  const icon = useMemo(
    () =>
      L.divIcon({
        className: 'picker-pin-anchor',
        iconSize: [0, 0],
        html: `<div class="picker-pin" style="--vibe:${style.color}"><span>${style.emoji}</span></div>`,
      }),
    [style.color, style.emoji],
  );

  /** Moves the pin and fills the address from a reverse lookup; a later move cancels an earlier lookup. */
  function dropAt(latlng: L.LatLng) {
    const { lat, lng } = latlng.wrap(); // a drag across a world copy can leave the ±180° range
    onChange({ latitude: lat, longitude: lng, locationName: null });
    reverseCtrl.current?.abort();
    const mine = new AbortController();
    reverseCtrl.current = mine;
    setLookingUp(true);
    void reverseGeocode(lat, lng, { signal: mine.signal }).then((name) => {
      if (mine.signal.aborted) return;
      setLookingUp(false);
      onChange({ latitude: lat, longitude: lng, locationName: clampName(name) });
    });
  }

  function runSearch() {
    if (q.length < 3) return;
    searchCtrl.current?.abort();
    const mine = new AbortController();
    searchCtrl.current = mine;
    setSearch({ status: 'searching' });
    void searchPlaces(q, mine.signal).then((r) => {
      if (mine.signal.aborted) return;
      setSearch(r.ok ? { status: 'done', places: r.places } : { status: 'error' });
    });
  }

  // The picker sits inside the event form, so it can't be a <form> of its own: Enter searches instead of submitting.
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    runSearch();
  }

  function choose(place: PlaceResult) {
    reverseCtrl.current?.abort();
    setLookingUp(false);
    onChange({ latitude: place.latitude, longitude: place.longitude, locationName: clampName(place.name) });
    setQuery(place.shortName);
    setSearch({ status: 'idle' });
    setFlyKey((k) => k + 1);
  }

  function locate() {
    if (!('geolocation' in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        dropAt(L.latLng(pos.coords.latitude, pos.coords.longitude));
        setFlyKey((k) => k + 1);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div className="picker">
      <div className="picker-search">
        <input
          className="form-input picker-input"
          type="search"
          placeholder="Search a place…"
          aria-label="Search a place"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="btn btn-small" onClick={runSearch} disabled={q.length < 3}>
          Search
        </button>
      </div>

      {search.status === 'searching' && <p className="picker-hint">Searching…</p>}
      {search.status === 'error' && (
        <p className="picker-hint error" role="alert">
          Place search is unavailable right now
        </p>
      )}
      {search.status === 'done' && search.places.length === 0 && <p className="picker-hint">No places found.</p>}
      {search.status === 'done' && search.places.length > 0 && (
        <ul className="picker-results" aria-label="Places">
          {search.places.map((p) => (
            <li key={`${p.latitude},${p.longitude}`}>
              <button type="button" className="picker-result" onClick={() => choose(p)}>
                <strong>{p.shortName}</strong>
                <small>{p.name}</small>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="picker-map-wrap">
        <MapContainer center={[value.latitude, value.longitude]} zoom={15} className="picker-map" scrollWheelZoom={false}>
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          />
          <Marker
            position={[value.latitude, value.longitude]}
            icon={icon}
            draggable
            title="Drag to the exact spot"
            eventHandlers={{ dragend: (e) => dropAt((e.target as L.Marker).getLatLng()) }}
          />
          <ClickToDrop onDrop={dropAt} />
          <FlyTo lat={value.latitude} lng={value.longitude} flyKey={flyKey} />
        </MapContainer>
        <button type="button" className="picker-locate" onClick={locate} disabled={locating}>
          <span aria-hidden="true">📍</span> {locating ? 'Finding you…' : 'Use my location'}
        </button>
      </div>

      <p className="picker-place" aria-live="polite">
        {lookingUp ? (
          <span className="muted">Finding the address…</span>
        ) : value.locationName ? (
          <>📍 {value.locationName}</>
        ) : (
          <span className="muted">Drag the pin or tap the map to set the spot.</span>
        )}
      </p>
      <p className="picker-attribution">
        Search ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
      </p>
    </div>
  );
}
