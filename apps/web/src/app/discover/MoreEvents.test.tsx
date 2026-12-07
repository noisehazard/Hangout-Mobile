import type { Listing } from '@hangout/shared';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ listings: vi.fn() }));
vi.mock('@/lib/api', () => ({ api }));

import { matchesFilters, MoreEvents } from './MoreEvents';

const CHISINAU = { lat: 47.0105, lng: 28.8638 };
const DAY = 86_400_000;

function listing(over: Partial<Listing> = {}): Listing {
  const start = new Date(Date.now() + 2 * DAY);
  return {
    id: 'afisha.md:1',
    source: 'afisha.md',
    title: 'Organ night',
    url: 'https://afisha.md/ro/events/x/1',
    vibe: 'Music',
    locationName: 'Sala cu Orgă',
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    ...over,
  };
}

const anyTime = { window: 'any' as const, vibe: null };

beforeEach(() => api.listings.mockReset());

describe('MoreEvents', () => {
  it('shows one vibe stamp per listing', async () => {
    api.listings.mockResolvedValue({ listings: [listing()] });
    const { container } = render(<MoreEvents center={CHISINAU} filters={anyTime} />);
    await screen.findByText('Organ night');
    expect(container.querySelectorAll('.stamp')).toHaveLength(1);
  });

  it('lists events with their venue and a "From afisha.md" tag, each linking to the original page in a new tab', async () => {
    api.listings.mockResolvedValue({ listings: [listing()] });
    render(<MoreEvents center={CHISINAU} filters={anyTime} />);
    expect(await screen.findByRole('heading', { name: 'More events in Chișinău' })).toBeInTheDocument();
    expect(screen.getByText('Organ night')).toBeInTheDocument();
    expect(screen.getByText('Sala cu Orgă')).toBeInTheDocument();
    expect(screen.getByTestId('source-tag')).toHaveTextContent('From afisha.md');
    const link = screen.getByRole('link', { name: /Organ night/ });
    expect(link).toHaveAttribute('href', 'https://afisha.md/ro/events/x/1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows nothing away from Chișinău and does not even ask', () => {
    const { container } = render(<MoreEvents center={{ lat: 44.43, lng: 26.1 }} filters={anyTime} />);
    expect(container).toBeEmptyDOMElement();
    expect(api.listings).not.toHaveBeenCalled();
  });

  it('shows nothing when there are none or loading fails', async () => {
    let fail!: (e: Error) => void;
    api.listings.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { container } = render(<MoreEvents center={CHISINAU} filters={anyTime} />);
    expect(api.listings).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error('offline')));
    expect(container).toBeEmptyDOMElement();

    api.listings.mockResolvedValue({ listings: [] });
    const empty = render(<MoreEvents center={CHISINAU} filters={anyTime} />);
    await act(async () => {});
    expect(empty.container).toBeEmptyDOMElement();
  });

  it('shows the first 12, then all on "Show all"', async () => {
    const many = Array.from({ length: 15 }, (_, i) => listing({ id: `afisha.md:${i}`, title: `Show ${i}` }));
    api.listings.mockResolvedValue({ listings: many });
    render(<MoreEvents center={CHISINAU} filters={anyTime} />);
    await screen.findByText('Show 0');
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 15' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(15);
  });

  it('follows the vibe filter', async () => {
    api.listings.mockResolvedValue({ listings: [listing(), listing({ id: 'afisha.md:2', title: 'A play', vibe: 'Chill' })] });
    render(<MoreEvents center={CHISINAU} filters={{ window: 'any', vibe: 'Chill' }} />);
    expect(await screen.findByText('A play')).toBeInTheDocument();
    expect(screen.queryByText('Organ night')).toBeNull();
  });
});

describe('matchesFilters', () => {
  const now = new Date('2026-11-25T10:00:00'); // a Wednesday, local time
  const at = (start: string, hours = 2) => {
    const s = new Date(start);
    return listing({ startsAt: s.toISOString(), endsAt: new Date(s.getTime() + hours * 3_600_000).toISOString() });
  };
  it('today: only events overlapping the rest of today', () => {
    expect(matchesFilters(at('2026-11-25T19:00:00'), { window: 'today', vibe: null }, now)).toBe(true);
    expect(matchesFilters(at('2026-11-26T19:00:00'), { window: 'today', vibe: null }, now)).toBe(false);
  });
  it('weekend: Saturday yes, Friday no', () => {
    expect(matchesFilters(at('2026-11-28T19:00:00'), { window: 'weekend', vibe: null }, now)).toBe(true);
    expect(matchesFilters(at('2026-11-27T19:00:00'), { window: 'weekend', vibe: null }, now)).toBe(false);
  });
});
