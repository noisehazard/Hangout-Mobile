import { describe, expect, it } from 'vitest';

import { atHandle, FriendSchema, InviteFriendInputSchema, SendFriendRequestInputSchema } from './friends';

const ID = '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c';

describe('friends contracts', () => {
  it('FriendSchema strips unknown fields and nulls a non-URL avatar', () => {
    const f = FriendSchema.parse({
      id: ID,
      handle: 'ana',
      avatarUrl: 'not a url',
      closeFriend: true,
      activeHangout: { id: ID, title: 'Park', extra: 1 },
      secret: 'x',
    });
    expect(f).toEqual({
      id: ID,
      handle: 'ana',
      avatarUrl: null,
      closeFriend: true,
      activeHangout: { id: ID, title: 'Park' },
    });
  });

  it('SendFriendRequestInputSchema turns " @Ana " into "Ana" and rejects ""', () => {
    expect(SendFriendRequestInputSchema.parse({ handle: ' @Ana ' }).handle).toBe('Ana');
    const bad = SendFriendRequestInputSchema.safeParse({ handle: '' });
    expect(bad.success).toBe(false);
    expect(SendFriendRequestInputSchema.safeParse({ handle: ' @ ' }).success).toBe(false);
    if (!bad.success) expect(bad.error.issues[0]?.message).toBe('Enter a handle');
  });

  it('SendFriendRequestInputSchema says how long a handle may be', () => {
    expect(SendFriendRequestInputSchema.safeParse({ handle: 'a'.repeat(30) }).success).toBe(true);
    const long = SendFriendRequestInputSchema.safeParse({ handle: 'a'.repeat(31) });
    expect(long.success).toBe(false);
    if (!long.success) expect(long.error.issues[0]?.message).toBe('Handles are at most 30 characters');
  });

  it('atHandle falls back to "friend" when there is no handle', () => {
    expect(atHandle('ana')).toBe('@ana');
    expect(atHandle(null)).toBe('friend');
    expect(atHandle('')).toBe('friend');
  });

  it('InviteFriendInputSchema needs a uuid', () => {
    expect(InviteFriendInputSchema.safeParse({ friendId: ID }).success).toBe(true);
    expect(InviteFriendInputSchema.safeParse({ friendId: 'x' }).success).toBe(false);
  });
});
