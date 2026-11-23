'use client';

import { type Listing, timeWindowRange } from '@hangout/shared';
import { useEffect, useState } from 'react';

import { whenLabel } from '@/lib/event-time';
import { DEFAULT_CENTER, distanceKm, type LatLng } from '@/lib/geo';
import { api } from '@/lib/api';
import { vibeStyle } from '@/lib/vibe-style';

import type { Filters } from './SearchPill';

/** Listings are all in Chișinău: show them only while the visitor is looking at it. */
const NEAR_KM = 30;
const FIRST = 12;

/** The same rule as the map's time filter: the event overlaps the chosen window. */
export function matchesFilters(l: Listing, f: Filters, now: Date): boolean {
  if (f.vibe && l.vibe !== f.vibe) return false;
  const { from, to } = timeWindowRange(f.window, now);
  if (from && Date.parse(l.endsAt) <= Date.parse(from)) return false;
  if (to && Date.parse(l.startsAt) > Date.parse(to)) return false;
  return true;
}

/**
 * "More events in Chișinău": imported events that aren't on the map yet (their venue has no
 * coordinates), as plain rows linking to the source's own page. Nothing shows when there are
 * none, when loading fails, or away from Chișinău.
 */
export function MoreEvents({ center, filters }: { center: LatLng; filters: Filters }) {
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const near = distanceKm(center, DEFAULT_CENTER) <= NEAR_KM;

  useEffect(() => {
    if (!near || listings !== null) return;
    let live = true;
    api
      .listings()
      .then((r) => live && setListings(r.listings))
      .catch(() => live && setListings([]));
    return () => {
      live = false;
    };
  }, [near, listings]);

  if (!near || !listings) return null;
  const now = new Date();
  const shown = listings.filter((l) => matchesFilters(l, filters, now));
  if (shown.length === 0) return null;
  const visible = showAll ? shown : shown.slice(0, FIRST);

  return (
    <section className="more-events" aria-labelledby="more-events-title">
      <h2 id="more-events-title" className="discover-heading">
        More events in Chișinău
      </h2>
      <p className="more-events-sub">Listed elsewhere, not on the map yet. Tickets and details on the original page.</p>
      <ul className="more-events-list">
        {visible.map((l) => {
          const style = vibeStyle(l.vibe);
          return (
            <li key={l.id}>
              <a className="more-event" href={l.url} target="_blank" rel="noopener noreferrer">
                <span className="more-event-emoji" style={{ ['--vibe' as string]: style.color }} aria-hidden="true">
                  {style.emoji}
                </span>
                <span className="more-event-body">
                  <span className="more-event-meta">
                    <span className="more-event-when">{whenLabel(l.startsAt, l.endsAt)}</span>
                    <span className="more-event-source" data-testid="source-tag">
                      From {l.source} ↗
                    </span>
                  </span>
                  <span className="more-event-title">{l.title}</span>
                  {l.locationName && <span className="more-event-place">{l.locationName}</span>}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {!showAll && shown.length > FIRST && (
        <button type="button" className="btn btn-small more-events-all" onClick={() => setShowAll(true)}>
          Show all {shown.length}
        </button>
      )}
    </section>
  );
}
