import { describe, expect, it } from 'vitest';
import { EventCardSchema, EventDetailSchema } from '@hangout/shared';
import { storageUrls } from '../common/storage-url';
import { toEventCard, toEventDetail, type EventRow } from './events.mappers';

const SUPA = 'https://abc.supabase.co';
const urls = storageUrls(SUPA);
const AVATAR = `${SUPA}/storage/v1/object/public/avatars/u/avatar.jpg?v=1`;
const PHOTO = `${SUPA}/storage/v1/object/public/event-photos/a.jpg`;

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
    const c = toEventCard(row, AVATAR, urls);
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
      source: null,
      host: { id: HOST, handle: 'maria', avatarUrl: AVATAR },
      approximate: true,
      visibility: 'friends',
      friendsGoing: 1,
      locationName: null,
    });
    EventCardSchema.parse(c);
  });

  it("nulls photo and avatar URLs that aren't this project's storage URLs", () => {
    expect(toEventCard({ ...row, photo_url: PHOTO }, AVATAR, urls)).toMatchObject({
      photoUrl: PHOTO,
      host: { avatarUrl: AVATAR },
    });
    const bad = toEventCard({ ...row, photo_url: 'https://evil.example/x.jpg' }, 'not a url', urls);
    expect(bad.photoUrl).toBeNull();
    expect(bad.host.avatarUrl).toBeNull();
  });
});

describe('toEventDetail', () => {
  const att = [{ id: ME, handle: 'me', avatarUrl: null }];
  it('sets isHost / isGoing from the caller and passes the link token', () => {
    const d = toEventDetail(row, null, att, ME, null, urls);
    expect(d).toMatchObject({ isHost: false, isGoing: true, linkToken: null, description: 'Hi', attendees: att });
    EventDetailSchema.parse(d);
    const h = toEventDetail(row, null, [], HOST, ID, urls);
    expect(h).toMatchObject({ isHost: true, isGoing: false, linkToken: ID });
  });

  it("nulls attendee avatars that aren't this project's avatars URLs", () => {
    const people = [
      { id: ME, handle: 'me', avatarUrl: 'https://evil.example/t.gif' },
      { id: HOST, handle: 'maria', avatarUrl: AVATAR },
    ];
    expect(toEventDetail(row, null, people, ME, null, urls).attendees.map((a) => a.avatarUrl)).toEqual([null, AVATAR]);
  });

  it('reports the stored location precision, so the host edit form can prefill it', () => {
    expect(toEventDetail(row, null, [], HOST, null, urls).precision).toBe('approx');
    expect(toEventDetail({ ...row, location_precision: 'exact' }, null, [], HOST, null, urls).precision).toBe('exact');
  });
});
