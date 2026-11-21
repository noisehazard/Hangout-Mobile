'use client';

import { type TimeWindow, type Vibe, VIBES } from '@hangout/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import { type PlaceResult, searchPlaces } from '@/lib/geocode';
import { vibeStyle } from '@/lib/vibe-style';

export type Filters = { window: TimeWindow; vibe: Vibe | null };

export const WINDOW_LABELS: Record<TimeWindow, string> = {
  any: 'Any time',
  now: 'Happening now',
  today: 'Today',
  weekend: 'This weekend',
};
const WINDOWS = Object.keys(WINDOW_LABELS) as TimeWindow[];

type Panel = 'where' | 'when' | 'vibe' | null;

type Props = {
  placeLabel: string;
  value: Filters;
  onChange: (next: Filters) => void;
  onPlace: (place: PlaceResult) => void;
  onLocate: () => void;
  locating?: boolean;
};

type SearchState = { status: 'idle' | 'searching' | 'error' } | { status: 'done'; places: PlaceResult[] };

/**
 * Place search runs only when the visitor submits (Enter or Search): Nominatim's usage policy forbids
 * search-as-you-type, however throttled. geocode.ts still keeps requests at least 1 s apart.
 */
function PlaceSearch({ onPlace, onLocate, locating }: Pick<Props, 'onPlace' | 'onLocate' | 'locating'>) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const ctrl = useRef<AbortController | null>(null);
  const q = query.trim();

  useEffect(() => () => ctrl.current?.abort(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.length < 3) return;
    ctrl.current?.abort();
    const mine = new AbortController();
    ctrl.current = mine;
    setState({ status: 'searching' });
    void searchPlaces(q, mine.signal).then((r) => {
      if (mine.signal.aborted) return;
      setState(r.ok ? { status: 'done', places: r.places } : { status: 'error' });
    });
  };

  return (
    <div>
      <form className="search-form" onSubmit={submit} role="search">
        <input
          className="search-input"
          type="search"
          autoFocus
          placeholder="Search a city or area"
          aria-label="Search a city or area"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn btn-small search-submit" disabled={q.length < 3}>
          Search
        </button>
      </form>
      <button type="button" className="search-option search-option-row" onClick={onLocate} disabled={locating}>
        <span aria-hidden="true">📍</span> {locating ? 'Finding you…' : 'Use my current location'}
      </button>
      {state.status === 'searching' && <p className="search-hint">Searching…</p>}
      {state.status === 'error' && (
        <p className="search-hint search-error" role="alert">
          Place search is unavailable right now
        </p>
      )}
      {state.status === 'done' && state.places.length === 0 && <p className="search-hint">No places found.</p>}
      {state.status === 'done' &&
        state.places.map((p) => (
          <button
            key={`${p.latitude},${p.longitude}`}
            type="button"
            className="search-option search-option-row"
            onClick={() => onPlace(p)}
          >
            <span aria-hidden="true">🗺️</span>
            <span className="search-place">
              <strong>{p.shortName}</strong>
              <small>{p.name}</small>
            </span>
          </button>
        ))}
      <p className="search-attribution">
        Search ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
      </p>
    </div>
  );
}

/** Airbnb-style pill: Where · When · Vibe, each opening a small panel. */
export function SearchPill({ placeLabel, value, onChange, onPlace, onLocate, locating }: Props) {
  const [panel, setPanel] = useState<Panel>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!panel) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setPanel(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPanel(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [panel]);

  const toggle = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  const vibeLabel = value.vibe ? `${vibeStyle(value.vibe).emoji} ${value.vibe}` : 'Any vibe';

  const segment = (p: Exclude<Panel, null>, label: string, text: string) => (
    <button
      type="button"
      className="search-segment"
      aria-expanded={panel === p}
      aria-haspopup="dialog"
      data-active={panel === p || undefined}
      onClick={() => toggle(p)}
    >
      <span className="search-segment-label">{label}</span>
      <span className="search-segment-value">{text}</span>
    </button>
  );

  return (
    <div className="search-pill" ref={ref}>
      <div className="search-pill-bar" data-open={panel !== null || undefined}>
        {segment('where', 'Where', placeLabel)}
        <span className="search-divider" aria-hidden="true" />
        {segment('when', 'When', WINDOW_LABELS[value.window])}
        <span className="search-divider" aria-hidden="true" />
        {segment('vibe', 'Vibe', vibeLabel)}
        <span className="search-pill-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
        </span>
      </div>

      {panel && (
        <div className="search-panel" role="dialog" aria-label={panel === 'where' ? 'Where' : panel === 'when' ? 'When' : 'Vibe'}>
          {panel === 'where' && (
            <PlaceSearch
              onLocate={() => {
                onLocate();
                setPanel(null);
              }}
              locating={locating}
              onPlace={(p) => {
                onPlace(p);
                setPanel(null);
              }}
            />
          )}
          {panel === 'when' && (
            <div className="search-chips">
              {WINDOWS.map((w) => (
                <button
                  key={w}
                  type="button"
                  className="search-chip"
                  aria-pressed={value.window === w}
                  onClick={() => {
                    onChange({ ...value, window: w });
                    setPanel(null);
                  }}
                >
                  {WINDOW_LABELS[w]}
                </button>
              ))}
            </div>
          )}
          {panel === 'vibe' && (
            <div className="search-chips">
              <button
                type="button"
                className="search-chip"
                aria-pressed={value.vibe === null}
                onClick={() => {
                  onChange({ ...value, vibe: null });
                  setPanel(null);
                }}
              >
                ✨ Any vibe
              </button>
              {VIBES.map((v) => (
                <button
                  key={v}
                  type="button"
                  className="search-chip"
                  aria-pressed={value.vibe === v}
                  onClick={() => {
                    onChange({ ...value, vibe: v });
                    setPanel(null);
                  }}
                >
                  <span aria-hidden="true">{vibeStyle(v).emoji}</span> {v}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
