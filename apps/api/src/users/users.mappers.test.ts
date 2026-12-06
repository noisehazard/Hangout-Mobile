import { describe, expect, it } from 'vitest';
import { storageUrls } from '../common/storage-url';
import { toBlocked, toPublicProfile, toUserHangout } from './users.mappers';

const urls = storageUrls('http://127.0.0.1:54321');
const A = '00000000-0000-4000-8000-00000000000a';
const OWN = 'http://127.0.0.1:54321/storage/v1/object/public/avatars/x/avatar.jpg?v=12';
const at = new Date('2026-01-01T00:00:00Z');
const row = (relationship: string, avatar: string | null = OWN) => ({
  id: A,
  handle: 'ana',
  avatar_url: avatar,
  verified: true,
  created_at: at,
  mutual_friends: 3,
  relationship,
  request_id: null,
  bio: 'Board games and long walks.',
});
const HANGOUT = {
  id: '00000000-0000-4000-8000-00000000000b',
  title: 'Chess in the park',
  vibe: 'games',
  startsAt: '2026-12-07T15:00:00.000Z',
  endsAt: '2026-12-07T17:00:00.000Z',
  goingCount: 3,
};

describe('users mappers', () => {
  it('maps a profile row and keeps this project avatar', () => {
    expect(toPublicProfile(row('friends'), urls, [HANGOUT])).toEqual({
      id: A,
      handle: 'ana',
      avatarUrl: OWN,
      verified: true,
      memberSince: at.toISOString(),
      mutualFriends: 3,
      relationship: 'friends',
      requestId: null,
      bio: 'Board games and long walks.',
      hangouts: [HANGOUT],
    });
  });

  it('drops a foreign avatar URL', () => {
    expect(toPublicProfile(row('none', 'https://evil.example/x.png'), urls, []).avatarUrl).toBeNull();
  });

  it('strips everything but the handle when the caller blocked them', () => {
    expect(toPublicProfile(row('i_blocked'), urls, [HANGOUT])).toEqual({
      id: A,
      handle: 'ana',
      avatarUrl: null,
      verified: false,
      memberSince: null,
      mutualFriends: 0,
      relationship: 'i_blocked',
      requestId: null,
      bio: null,
      hangouts: [],
    });
  });

  it('maps a hosted hangout row, renaming theme to vibe and counting goers', () => {
    expect(
      toUserHangout({
        id: HANGOUT.id,
        title: 'Chess in the park',
        theme: 'games',
        starts_at: new Date(HANGOUT.startsAt),
        ends_at: '2026-12-07T17:00:00+00:00',
        attendee_count: '3',
      }),
    ).toEqual(HANGOUT);
  });

  it('maps blocked rows', () => {
    expect(toBlocked({ profile_id: A, handle: null, avatar_url: 'https://evil.example/x.png' }, urls)).toEqual({
      id: A,
      handle: null,
      avatarUrl: null,
    });
  });
});
