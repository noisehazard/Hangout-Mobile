import type { BlockedUser, PublicProfile, Relationship, UserHangout } from '@hangout/shared';
import type { StorageUrls } from '../common/storage-url';

export type ProfileRow = {
  id: string;
  handle: string | null;
  avatar_url: string | null;
  verified: boolean;
  created_at: Date | string;
  mutual_friends: number;
  relationship: string;
  request_id: string | null;
  bio: string | null;
};
export type UserHangoutRow = {
  id: string;
  title: string;
  theme: string | null;
  starts_at: Date | string;
  ends_at: Date | string;
  attendee_count: number | string;
};

export function toUserHangout(r: UserHangoutRow): UserHangout {
  return {
    id: r.id,
    title: r.title,
    vibe: r.theme,
    startsAt: new Date(r.starts_at).toISOString(),
    endsAt: new Date(r.ends_at).toISOString(),
    goingCount: Number(r.attendee_count),
  };
}
export type BlockedRow = { profile_id: string; handle: string | null; avatar_url: string | null };

/** Someone the caller blocked shows as a handle and nothing else. */
export function toPublicProfile(r: ProfileRow, urls: StorageUrls, hangouts: UserHangout[]): PublicProfile {
  const relationship = r.relationship as Relationship;
  if (relationship === 'i_blocked') {
    return {
      id: r.id,
      handle: r.handle,
      avatarUrl: null,
      verified: false,
      memberSince: null,
      mutualFriends: 0,
      relationship,
      requestId: null,
      bio: null,
      hangouts: [],
    };
  }
  return {
    id: r.id,
    handle: r.handle,
    avatarUrl: urls.avatar(r.avatar_url),
    verified: r.verified,
    memberSince: r.created_at == null ? null : new Date(r.created_at).toISOString(),
    mutualFriends: r.mutual_friends,
    relationship,
    requestId: r.request_id,
    bio: r.bio ?? null,
    hangouts,
  };
}

export function toBlocked(r: BlockedRow, urls: StorageUrls): BlockedUser {
  return { id: r.profile_id, handle: r.handle, avatarUrl: urls.avatar(r.avatar_url) };
}
