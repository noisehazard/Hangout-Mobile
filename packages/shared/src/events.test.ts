import { describe, expect, it } from 'vitest';

import {
  BBoxSchema,
  EventInputSchema,
  PublicEventCardSchema,
  PublicEventCardStrictSchema,
} from './events';

const CARD = {
  id: '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c',
  title: 'Coffee',
  vibe: 'Coffee',
  photoUrl: null,
  latitude: 47,
  longitude: 28.8,
  startsAt: '2026-11-21T10:00:00+00:00',
  endsAt: '2026-11-21T12:00:00Z',
  goingCount: 3,
  business: null,
};

const INPUT = {
  title: 'Coffee',
  description: '',
  vibe: 'Coffee',
  latitude: 47,
  longitude: 28.8,
  locationName: null,
  startsAt: '2026-11-21T10:00:00Z',
  endsAt: '2026-11-21T12:00:00Z',
  photoUrl: null,
  precision: 'exact',
  visibility: 'public',
};

describe('PublicEventCardStrictSchema', () => {
  it('accepts a valid card', () => {
    expect(PublicEventCardStrictSchema.safeParse(CARD).success).toBe(true);
  });
  it('the non-strict card strips an extra key instead of failing', () => {
    const r = PublicEventCardSchema.safeParse({ ...CARD, host: { id: 'x' } });
    expect(r.success).toBe(true);
    expect(r.data).not.toHaveProperty('host');
  });
  it('rejects an extra host key', () => {
    expect(PublicEventCardStrictSchema.safeParse({ ...CARD, host: { id: 'x' } }).success).toBe(false);
  });
});

describe('EventInputSchema', () => {
  it('accepts valid input', () => {
    expect(EventInputSchema.safeParse(INPUT).success).toBe(true);
  });
  it('rejects endsAt <= startsAt', () => {
    expect(EventInputSchema.safeParse({ ...INPUT, endsAt: INPUT.startsAt }).success).toBe(false);
  });
  it('rejects an unknown vibe', () => {
    expect(EventInputSchema.safeParse({ ...INPUT, vibe: 'Karaoke' }).success).toBe(false);
  });
  it("rejects visibility 'invite'", () => {
    expect(EventInputSchema.safeParse({ ...INPUT, visibility: 'invite' }).success).toBe(false);
  });
});

describe('BBoxSchema', () => {
  const ok = { minLat: 46, minLng: 28, maxLat: 48, maxLng: 29 };
  it('accepts a valid box', () => {
    expect(BBoxSchema.safeParse(ok).success).toBe(true);
  });
  it('rejects min > max', () => {
    const r = BBoxSchema.safeParse({ ...ok, minLat: 49 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Invalid area');
  });
});
