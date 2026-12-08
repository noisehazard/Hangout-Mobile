import { describe, expect, it } from 'vitest';

import { clusterCover, clusterHtml, escapeHtml, HOT_GOING, pinHtml, pinThumbUrl } from './pin-html';
import type { DiscoverEvent } from './useDiscover';

const base = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Board games',
  vibe: 'Chill',
  photoUrl: null,
  latitude: 47,
  longitude: 28.8,
  startsAt: '2026-12-09T18:00:00.000Z',
  endsAt: '2026-12-09T20:00:00.000Z',
  goingCount: 0,
  business: null,
} as unknown as DiscoverEvent;

const ev = (over: Record<string, unknown>) => ({ ...base, ...over }) as unknown as DiscoverEvent;

describe('pin html', () => {
  it('escapes the title', () => {
    const html = pinHtml(ev({ title: '<img src=x onerror=alert(1)>' }), '20:00', false);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });

  it('shows the time when there is no picture, the picture when there is one', () => {
    expect(pinHtml(base, '20:00', false)).toContain('<span class="glow-pin-fallback">20:00</span>');
    expect(pinHtml(ev({ photoUrl: 'https://x.supabase.co/a.jpg' }), '20:00', false)).toContain(
      '<img src="https://x.supabase.co/a.jpg"',
    );
  });

  it('loads a listing image through the image optimiser', () => {
    const url = pinThumbUrl(ev({ source: { name: 'afisha.md', url: 'https://afisha.md/e/1', imageUrl: 'https://i.simpalsmedia.com/a b.webp' } }));
    expect(url).toBe('/_next/image?url=https%3A%2F%2Fi.simpalsmedia.com%2Fa%20b.webp&w=128&q=75');
  });

  it('badges friends going and marks busy hangouts hot', () => {
    expect(pinHtml(base, '20:00', false)).not.toContain('glow-pin-friends');
    const html = pinHtml(ev({ friendsGoing: 3, goingCount: HOT_GOING }), '20:00', true);
    expect(html).toContain('3 friends going');
    expect(html).toContain('class="glow-pin pops is-hot is-live"');
    expect(html).toMatch(/animation-delay:(0|60|120|180|240|300)ms/);
    expect(pinHtml(ev({ friendsGoing: 1 }), '20:00', false)).toContain('1 friend going');
  });

  it('pops in only when asked', () => {
    expect(pinHtml(base, '20:00', false, false)).toContain('class="glow-pin"');
    expect(clusterHtml(undefined, 3, false)).toContain('class="glow-cluster"');
    expect(clusterHtml(undefined, 3)).toContain('class="glow-cluster pops"');
  });

  it('covers a cluster with the hangout most friends go to, then the busiest', () => {
    const a = ev({ id: 'a', goingCount: 20 });
    const b = ev({ id: 'b', friendsGoing: 1, goingCount: 2 });
    const c = ev({ id: 'c', goingCount: 30 });
    expect(clusterCover([a, b, c])?.id).toBe('b');
    expect(clusterCover([a, c])?.id).toBe('c');
    expect(clusterHtml(c, 5)).toContain('glow-cluster pops is-hot');
    expect(clusterHtml(undefined, 5)).toContain('<span class="glow-cluster-count">5</span>');
  });
});
