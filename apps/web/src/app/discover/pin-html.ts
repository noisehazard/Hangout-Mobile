import type { DiscoverEvent } from './useDiscover';

/** A hangout with at least this many going glows on the map. */
export const HOT_GOING = 8;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** For text and attribute values put into Leaflet's divIcon HTML (titles are user text). */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Friends going: only signed-in results carry it. */
export function friendsOf(e: DiscoverEvent): number {
  return 'friendsGoing' in e ? e.friendsGoing : 0;
}

export function isHot(e: DiscoverEvent): boolean {
  return e.goingCount >= HOT_GOING;
}

/**
 * The pin's small picture: the hangout's own photo, else its listing's image through the website's
 * image optimiser (as on the cards, so visitors never contact the source site), else none.
 */
export function pinThumbUrl(e: DiscoverEvent): string | null {
  if (e.photoUrl) return e.photoUrl;
  const listing = e.source?.imageUrl;
  // q must be one of next.config `images.qualities` (default [75]), or the optimiser answers 400.
  return listing ? `/_next/image?url=${encodeURIComponent(listing)}&w=128&q=75` : null;
}

/** The hangout a cluster shows on top: most friends going, then most going, then soonest. */
export function clusterCover(events: DiscoverEvent[]): DiscoverEvent | undefined {
  return [...events].sort(
    (a, b) => friendsOf(b) - friendsOf(a) || b.goingCount - a.goingCount || a.startsAt.localeCompare(b.startsAt),
  )[0];
}

const PEOPLE_ICON =
  '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.3-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.6c2.8.2 4.7 1.9 5.5 5.4"/></svg>';

function thumb(e: DiscoverEvent | undefined, fallback: string): string {
  const url = e ? pinThumbUrl(e) : null;
  return url
    ? `<img src="${escapeHtml(url)}" alt="" decoding="async">`
    : `<span class="glow-pin-fallback">${escapeHtml(fallback)}</span>`;
}

/** 0–300 ms, steady per hangout, so pins pop in one after another rather than all at once. */
export function popDelayMs(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h % 6) * 60;
}

/**
 * One hangout's pin: its picture (or its time), a friends badge, and its title under it. `pop` adds the pop-in;
 * Leaflet rebuilds a marker's element whenever clusters re-form, so the map asks for it only the first time.
 */
export function pinHtml(e: DiscoverEvent, timeLabel: string, live: boolean, pop = true): string {
  const friends = friendsOf(e);
  const cls = ['glow-pin', pop && 'pops', isHot(e) && 'is-hot', live && 'is-live'].filter(Boolean).join(' ');
  const badge =
    friends > 0
      ? `<span class="glow-pin-friends" title="${friends} friend${friends === 1 ? '' : 's'} going">${PEOPLE_ICON}${friends}</span>`
      : '';
  return (
    `<div class="${cls}" style="animation-delay:${popDelayMs(e.id)}ms">` +
    `<div class="glow-pin-photo">${thumb(e, timeLabel)}${badge}</div>` +
    `<span class="glow-pin-title">${escapeHtml(e.title)}</span>` +
    `</div>`
  );
}

/** A cluster: its cover hangout's picture on a little stack, with the count. */
export function clusterHtml(cover: DiscoverEvent | undefined, count: number, pop = true): string {
  const hot = cover && isHot(cover) ? ' is-hot' : '';
  return (
    `<div class="glow-cluster${pop ? ' pops' : ''}${hot}">` +
    `<div class="glow-cluster-back"></div>` +
    `<div class="glow-pin-photo">${thumb(cover, String(count))}</div>` +
    `<span class="glow-cluster-count">${count}</span>` +
    `</div>`
  );
}
