import { describe, expect, it } from 'vitest';
import { EventCardSchema, EventDetailSchema } from '@hangout/shared';
import { toEventCard, toEventDetail, type EventRow } from './events.mappers';

const ID = '11111111-1111-4111-8111-111111111111';
const HOST = '22222222-2222-4222-8222-222222222222';
const ME = '33333333-3333-4333-8333-333333333333';

const row: EventRow = {
  id: ID,
  host_id: HOST,
  host_handle: 'maria',
  title: 'Coffee',
  description: 'Hi',
  theme: 'Coffee',
  photo_url: null,
  latitude: '47.01',
  longitude: 28.86,
  open_to_strangers: true,
  starts_at: new Date('2026-11-21T10:00:00Z'),
  ends_at: '2026-11-21T12:00:00+00:00',
  attendee_count: '3',
  location_name: null,
  friends_going: 1,
  location_precision: 'approx',
  approximate: true,
  visibility: 'friends',
};

describe('toEventCard', () => {
  it('maps snake_case to camelCase and keeps a null photo null', () => {
    const c = toEventCard(row, 'https://x.test/a.png');
    expect(c).toEqual({
      id: ID,
      title: 'Coffee',
      vibe: 'Coffee',
      photoUrl: null,
      latitude: 47.01,
      longitude: 28.86,
      startsAt: '2026-11-21T10:00:00.000Z',
      endsAt: '2026-11-21T12:00:00.000Z',
      goingCount: 3,
      business: null,
      host: { id: HOST, handle: 'maria', avatarUrl: 'https://x.test/a.png' },
      approximate: true,
      visibility: 'friends',
      friendsGoing: 1,
      locationName: null,
    });
    EventCardSchema.parse(c);
  });
});

describe('toEventDetail', () => {
  const att = [{ id: ME, handle: 'me', avatarUrl: null }];
  it('sets isHost / isGoing from the caller and passes the link token', () => {
    const d = toEventDetail(row, null, att, ME, null);
    expect(d).toMatchObject({ isHost: false, isGoing: true, linkToken: null, description: 'Hi', attendees: att });
    EventDetailSchema.parse(d);
    const h = toEventDetail(row, null, [], HOST, ID);
    expect(h).toMatchObject({ isHost: true, isGoing: false, linkToken: ID });
  });

  it('reports the stored location precision, so the host edit form can prefill it', () => {
    expect(toEventDetail(row, null, [], HOST, null).precision).toBe('approx');
    expect(toEventDetail({ ...row, location_precision: 'exact' }, null, [], HOST, null).precision).toBe('exact');
  });
});
