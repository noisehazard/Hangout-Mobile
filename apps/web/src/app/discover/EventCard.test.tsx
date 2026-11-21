import type { EventCard as SignedInCard, PublicEventCard } from '@hangout/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EventCard } from './EventCard';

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
    expect(screen.getByText(/5 going · 2 friends/)).toBeInTheDocument();
  });

  it('carries the scroll-target id only when it is the anchor card', () => {
    const { container, rerender } = render(<EventCard event={pub} center={null} />);
    expect(container.querySelector('[id]')).toBeNull();
    rerender(<EventCard event={pub} center={null} anchor />);
    expect(container.querySelector(`#card-${pub.id}`)).not.toBeNull();
  });

  it('names a verified business host on a public card', () => {
    render(<EventCard event={{ ...pub, business: { name: 'Vinăria X', verified: true } }} center={null} />);
    expect(screen.getByText(/Vinăria X/)).toBeInTheDocument();
  });
});
