import { describe, expect, it } from 'vitest';

import {
  sourceImageUrl,
  BBoxSchema,
  EventDetailSchema,
  EventInputSchema,
  EventListSchema,
  MessageSchema,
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

describe('photo and avatar URLs fall back to null', () => {
  const PERSON = { id: '4f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c', handle: 'ana', avatarUrl: 'not a url' };
  const FULL = {
    ...CARD,
    photoUrl: 'not a url',
    host: PERSON,
    approximate: false,
    visibility: 'public',
    friendsGoing: 0,
    locationName: null,
  };

  it('an invalid photoUrl parses as null instead of failing the card', () => {
    const r = PublicEventCardStrictSchema.safeParse({ ...CARD, photoUrl: 'not a url' });
    expect(r.success).toBe(true);
    expect(r.data?.photoUrl).toBeNull();
    expect(PublicEventCardSchema.parse({ ...CARD, photoUrl: 42 }).photoUrl).toBeNull();
  });

  it('one bad row does not fail a whole list', () => {
    const list = EventListSchema.parse({ events: [FULL, { ...FULL, photoUrl: 'https://ok.example/p.jpg' }], truncated: false });
    expect(list.events.map((e) => e.photoUrl)).toEqual([null, 'https://ok.example/p.jpg']);
    expect(list.events[0].host.avatarUrl).toBeNull();
  });

  it('an invalid avatarUrl parses as null on attendees and chat authors', () => {
    const d = EventDetailSchema.parse({
      ...FULL,
      description: '',
      attendees: [PERSON],
      isHost: false,
      isGoing: false,
      linkToken: null,
      precision: 'exact',
    });
    expect(d.attendees[0].avatarUrl).toBeNull();
    const m = MessageSchema.parse({ id: CARD.id, body: 'hi', createdAt: CARD.endsAt, author: PERSON });
    expect(m.author.avatarUrl).toBeNull();
  });

  it('a valid URL is kept', () => {
    expect(PublicEventCardSchema.parse({ ...CARD, photoUrl: 'https://ok.example/p.jpg' }).photoUrl).toBe(
      'https://ok.example/p.jpg',
    );
  });
});

describe('EventInputSchema', () => {
  it('accepts valid input', () => {
    expect(EventInputSchema.safeParse(INPUT).success).toBe(true);
  });
  it('still rejects an invalid photoUrl (writes are not tolerant)', () => {
    expect(EventInputSchema.safeParse({ ...INPUT, photoUrl: 'not a url' }).success).toBe(false);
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

describe('sourceImageUrl', () => {
  it('keeps https images on the source sites\' image hosts only', () => {
    expect(sourceImageUrl('https://files.iticket.md/events/1/a.jpg')).toBe('https://files.iticket.md/events/1/a.jpg');
    expect(sourceImageUrl('https://i.simpalsmedia.com/afisha.md/cover/a.webp')).toBe('https://i.simpalsmedia.com/afisha.md/cover/a.webp');
    for (const bad of [
      'http://files.iticket.md/a.jpg',
      'https://evil.example/a.jpg',
      'https://files.iticket.md.evil.example/a.jpg',
      'https://user:pw@files.iticket.md/a.jpg',
      'https://files.iticket.md:8443/a.jpg',
      'not a url',
      null,
    ]) {
      expect(sourceImageUrl(bad)).toBeNull();
    }
  });
});

describe('source (where an imported hangout came from)', () => {
  it('keeps a source with an https listing link', () => {
    const c = PublicEventCardStrictSchema.parse({ ...CARD, source: { name: 'afisha.md', url: 'https://afisha.md/ro/events/1' } });
    expect(c.source).toEqual({ name: 'afisha.md', url: 'https://afisha.md/ro/events/1', imageUrl: null });
  });
  it("keeps the listing's https image; a missing or non-https one is null", () => {
    const img = 'https://i.simpalsmedia.com/afisha.md/cover/775x390/a.webp';
    const c = PublicEventCardSchema.parse({ ...CARD, source: { name: 'afisha.md', url: null, imageUrl: img } });
    expect(c.source?.imageUrl).toBe(img);
    const bad = PublicEventCardSchema.parse({ ...CARD, source: { name: 'afisha.md', url: null, imageUrl: 'http://x.example/a.jpg' } });
    expect(bad.source).toEqual({ name: 'afisha.md', url: null, imageUrl: null });
  });
  it('a missing source (older API) parses as null', () => {
    expect(PublicEventCardSchema.parse(CARD).source).toBeNull();
  });
  it('a non-https link is dropped but the tag stays', () => {
    const c = PublicEventCardSchema.parse({ ...CARD, source: { name: 'afisha.md', url: 'javascript:alert(1)' } });
    expect(c.source).toEqual({ name: 'afisha.md', url: null, imageUrl: null });
  });
  it('a malformed source becomes null instead of failing the card', () => {
    expect(PublicEventCardSchema.parse({ ...CARD, source: { name: '' } }).source).toBeNull();
  });
});
