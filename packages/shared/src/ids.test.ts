import { describe, expect, it } from 'vitest';

import { FriendsListSchema, InviteFriendInputSchema } from './friends';

// Seeded and older accounts on live have ids that aren't random v4 UUIDs
// (00000000-…-0000000000f2). One such friend used to fail the whole friends list.
describe('ids', () => {
  const seeded = '00000000-0000-0000-0000-0000000000f2';

  it('accepts any well-formed UUID, not only v4', () => {
    const r = FriendsListSchema.safeParse({
      friends: [{ id: seeded, handle: 'tester', avatarUrl: null, closeFriend: false, activeHangout: null }],
    });
    expect(r.success).toBe(true);
    expect(InviteFriendInputSchema.safeParse({ friendId: seeded }).success).toBe(true);
  });

  it('still rejects text that is not a UUID', () => {
    expect(InviteFriendInputSchema.safeParse({ friendId: 'tester' }).success).toBe(false);
  });
});
