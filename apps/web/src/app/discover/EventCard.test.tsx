import type { EventCard as SignedInCard, PublicEventCard } from '@hangout/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EventCard } from './EventCard';

const HOUR = 3_600_000;

const pub: PublicEventCard = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Board games night',
  vibe: 'Chill',
  photoUrl: null,
  latitude: 47.0105,
  longitude: 28.8638,
  startsAt: '2030-01-01T17:00:00.000Z',
  endsAt: '2030-01-01T20:00:00.000Z',
  goingCount: 5,
  business: null,
  source: null,
};

const signedIn: SignedInCard = {
  ...pub,
  host: { id: '22222222-2222-4222-8222-222222222222', handle: 'maria', avatarUrl: null },
  approximate: false,
  visibility: 'public',
  friendsGoing: 2,
  locationName: 'Parcul Valea Morilor',
};

describe('EventCard', () => {
  it('shows a flyer with the weekday and time when there is no photo', () => {
    const { container } = render(
      <EventCard event={{ ...pub, photoUrl: null, startsAt: '2026-12-12T17:30:00Z', endsAt: '2026-12-12T20:00:00Z' }} center={null} />,
    );
    expect(screen.getByText('Sat')).toBeInTheDocument();
    expect(screen.getByText('19:30')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('shows a public card with its distance and count and no people', () => {
    const { container } = render(<EventCard event={pub} center={{ lat: 47.0205, lng: 28.8638 }} />);
    expect(screen.getByText('Board games night')).toBeInTheDocument();
    expect(screen.getByText(/5 going/)).toBeInTheDocument();
    expect(screen.getByText(/~1\.1 km/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/@|maria|friend|Hosted by/i);
    expect(container.querySelector('[data-testid="host"]')).toBeNull();
  });

  it('shows the host and friends going on a signed-in card', () => {
    render(<EventCard event={signedIn} center={null} />);
    expect(screen.getByTestId('host')).toHaveAccessibleName('Hosted by @maria');
    expect(screen.getByText(/5 going · 2 friends going/)).toBeInTheDocument();
  });

  it('says friends here while live and shows nothing at zero', () => {
    const now = Date.now();
    const live = { ...signedIn, friendsGoing: 1, startsAt: new Date(now - HOUR).toISOString(), endsAt: new Date(now + HOUR).toISOString() };
    const { rerender, container } = render(<EventCard event={live} center={null} />);
    expect(screen.getByText(/1 friend here/)).toBeInTheDocument();
    rerender(<EventCard event={{ ...live, friendsGoing: 0 }} center={null} />);
    expect(container.textContent).not.toMatch(/friend/i);
  });

  it('carries the scroll-target id only when it is the anchor card', () => {
    const { container, rerender } = render(<EventCard event={pub} center={null} />);
    expect(container.querySelector('[id]')).toBeNull();
    rerender(<EventCard event={pub} center={null} anchor />);
    expect(container.querySelector(`#card-${pub.id}`)).not.toBeNull();
  });

  it('names a verified business host on a public card', () => {
    render(<EventCard event={{ ...pub, business: { name: 'Vinăria X', verified: true } }} center={null} />);
    expect(screen.getByText(/Verified.*Vinăria X/)).toBeInTheDocument();
  });

  it('tags an imported hangout with its source', () => {
    render(<EventCard event={{ ...pub, source: { name: 'afisha.md', url: 'https://afisha.md/ro/events/1', imageUrl: null } }} center={null} />);
    expect(screen.getByTestId('source-tag')).toHaveTextContent('From afisha.md');
  });

  it("shows an imported hangout's listing image through the image proxy, not straight from the site", () => {
    const img = 'https://files.iticket.md/events/1/a.jpg';
    render(<EventCard event={{ ...pub, photoUrl: null, source: { name: 'iticket.md', url: null, imageUrl: img } }} center={null} />);
    const el = screen.getByTestId('listing-image');
    // Same-origin proxy path (the test environment prefixes its own origin).
    expect(new URL(el.getAttribute('src')!, 'http://localhost').pathname).toBe('/_next/image');
    expect(decodeURIComponent(el.getAttribute('src')!)).toContain(img);
  });

  it("shows no source tag on people's own hangouts", () => {
    render(<EventCard event={pub} center={null} />);
    expect(screen.queryByTestId('source-tag')).toBeNull();
  });
});
