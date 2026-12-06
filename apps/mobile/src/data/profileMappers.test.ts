import { rowToPublicProfile, rowToUserHangout } from './profileMappers';

describe('rowToPublicProfile', () => {
  it('maps every field from snake_case to camelCase', () => {
    expect(
      rowToPublicProfile({
        id: 'u1',
        handle: 'ana',
        avatar_url: 'https://x.co/a.jpg?v=1',
        verified: true,
        created_at: '2026-07-01T10:00:00.000Z',
        mutual_friends: 3,
        relationship: 'incoming',
        request_id: 'r9',
        bio: 'Board games.',
      }),
    ).toEqual({
      id: 'u1',
      handle: 'ana',
      avatarUrl: 'https://x.co/a.jpg?v=1',
      verified: true,
      createdAt: '2026-07-01T10:00:00.000Z',
      mutualFriends: 3,
      relationship: 'incoming',
      requestId: 'r9',
      bio: 'Board games.',
      hangouts: [],
    });
  });

  it('treats a missing bio (older database) as null', () => {
    const p = rowToPublicProfile({
      id: 'u3',
      handle: 'lu',
      avatar_url: null,
      verified: false,
      created_at: '2026-07-02T10:00:00.000Z',
      mutual_friends: 0,
      relationship: 'none',
      request_id: null,
    });
    expect(p.bio).toBeNull();
  });
});

describe('rowToUserHangout', () => {
  it('maps a hosted hangout row, renaming theme to vibe', () => {
    expect(
      rowToUserHangout({
        id: 'e1',
        title: 'Chess in the park',
        theme: 'games',
        starts_at: '2026-12-07T15:00:00+00:00',
        ends_at: '2026-12-07T17:00:00+00:00',
        attendee_count: 3,
      }),
    ).toEqual({
      id: 'e1',
      title: 'Chess in the park',
      vibe: 'games',
      startsAt: '2026-12-07T15:00:00+00:00',
      endsAt: '2026-12-07T17:00:00+00:00',
      goingCount: 3,
    });
  });

  it('preserves a null avatar and null request id', () => {
    const p = rowToPublicProfile({
      id: 'u2',
      handle: 'mo',
      avatar_url: null,
      verified: false,
      created_at: '2026-07-02T10:00:00.000Z',
      mutual_friends: 0,
      relationship: 'none',
      request_id: null,
    });
    expect(p.avatarUrl).toBeNull();
    expect(p.requestId).toBeNull();
  });
});
