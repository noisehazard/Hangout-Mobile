export type Relationship = 'self' | 'friends' | 'outgoing' | 'incoming' | 'i_blocked' | 'none';

export type PublicProfile = {
  id: string;
  handle: string;
  avatarUrl: string | null;
  verified: boolean;
  createdAt: string;
  mutualFriends: number;
  relationship: Relationship;
  requestId: string | null;
  bio: string | null;
  hangouts: UserHangout[];
};

/** One of the hangouts a person hosts, as listed on their profile (no location). */
export type UserHangout = {
  id: string;
  title: string;
  vibe: string | null;
  startsAt: string;
  endsAt: string;
  goingCount: number;
};

export type UserHangoutRow = {
  id: string;
  title: string;
  theme: string | null;
  starts_at: string;
  ends_at: string;
  attendee_count: number;
};

export function rowToUserHangout(row: UserHangoutRow): UserHangout {
  return {
    id: row.id,
    title: row.title,
    vibe: row.theme,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    goingCount: Number(row.attendee_count),
  };
}

export type PublicProfileRow = {
  id: string;
  handle: string;
  avatar_url: string | null;
  verified: boolean;
  created_at: string;
  mutual_friends: number;
  relationship: Relationship;
  request_id: string | null;
  /** Missing before migration 0036. */
  bio?: string | null;
};

export function rowToPublicProfile(row: PublicProfileRow, hangouts: UserHangout[] = []): PublicProfile {
  return {
    id: row.id,
    handle: row.handle,
    avatarUrl: row.avatar_url,
    verified: row.verified,
    createdAt: row.created_at,
    mutualFriends: row.mutual_friends,
    relationship: row.relationship,
    requestId: row.request_id,
    bio: row.bio ?? null,
    hangouts,
  };
}
