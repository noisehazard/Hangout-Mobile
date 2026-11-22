import { describe, expect, it } from 'vitest';
import { storageUrls } from '../common/storage-url';
import { toBlocked, toPublicProfile } from './users.mappers';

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
});

describe('users mappers', () => {
  it('maps a profile row and keeps this project avatar', () => {
    expect(toPublicProfile(row('friends'), urls)).toEqual({
      id: A,
      handle: 'ana',
      avatarUrl: OWN,
      verified: true,
      memberSince: at.toISOString(),
      mutualFriends: 3,
      relationship: 'friends',
      requestId: null,
    });
  });

  it('drops a foreign avatar URL', () => {
    expect(toPublicProfile(row('none', 'https://evil.example/x.png'), urls).avatarUrl).toBeNull();
  });

  it('strips everything but the handle when the caller blocked them', () => {
    expect(toPublicProfile(row('i_blocked'), urls)).toEqual({
      id: A,
      handle: 'ana',
      avatarUrl: null,
      verified: false,
      memberSince: null,
      mutualFriends: 0,
      relationship: 'i_blocked',
      requestId: null,
    });
  });

  it('maps blocked rows', () => {
    expect(toBlocked({ profile_id: A, handle: null, avatar_url: 'https://evil.example/x.png' }, urls)).toEqual({
      id: A,
      handle: null,
      avatarUrl: null,
    });
  });
});
