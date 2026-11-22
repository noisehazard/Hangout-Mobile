import { describe, expect, it } from 'vitest';
import { storageUrls } from '../common/storage-url';
import { toFriends, toInvite, toRequest } from './friends.mappers';

const urls = storageUrls('http://127.0.0.1:54321');
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const row = (id: string, handle: string | null, avatar: string | null = null) => ({
  friend_id: id,
  handle,
  avatar_url: avatar,
  active_event_id: null,
  active_event_title: null,
});

describe('friends mappers', () => {
  it('sorts by handle case-insensitively with null handles last, and flags close friends', () => {
    const out = toFriends([row(A, 'bob'), row(B, null), row(C, 'Alice')], new Set([C]), urls);
    expect(out.map((f) => f.handle)).toEqual(['Alice', 'bob', null]);
    expect(out.map((f) => f.closeFriend)).toEqual([true, false, false]);
  });

  it('turns a foreign avatar URL into null and keeps this project avatar URL', () => {
    const own = 'http://127.0.0.1:54321/storage/v1/object/public/avatars/x.jpg';
    const out = toFriends([row(A, 'a', 'https://evil.example/x.png'), row(B, 'b', own)], new Set(), urls);
    expect(out[0].avatarUrl).toBeNull();
    expect(out[1].avatarUrl).toBe(own);
  });

  it('maps an active hangout only when both id and title exist', () => {
    const [f] = toFriends([{ ...row(A, 'a'), active_event_id: B, active_event_title: 'Coffee' }], new Set(), urls);
    expect(f.activeHangout).toEqual({ id: B, title: 'Coffee' });
  });

  it('maps requests and invites', () => {
    const at = new Date('2026-01-01T00:00:00Z');
    const r = toRequest(
      { request_id: A, requester_id: B, handle: 'h', avatar_url: 'https://evil.example/x.png', created_at: at },
      urls,
    );
    expect(r).toEqual({ id: A, from: { id: B, handle: 'h', avatarUrl: null }, createdAt: at.toISOString() });
    const i = toInvite({ invite_id: A, event_id: B, event_title: 'T', inviter_handle: null, created_at: at });
    expect(i).toEqual({ id: A, hangout: { id: B, title: 'T' }, fromHandle: null, createdAt: at.toISOString() });
  });
});
