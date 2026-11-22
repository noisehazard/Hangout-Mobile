import type { Friend, FriendRequest, Invite } from '@hangout/shared';
import type { StorageUrls } from '../common/storage-url';

type Ts = Date | string;
export type FriendRow = {
  friend_id: string;
  handle: string | null;
  avatar_url: string | null;
  active_event_id: string | null;
  active_event_title: string | null;
};
export type RequestRow = {
  request_id: string;
  requester_id: string;
  handle: string | null;
  avatar_url: string | null;
  created_at: Ts;
};
export type InviteRow = {
  invite_id: string;
  event_id: string;
  event_title: string;
  inviter_handle: string | null;
  created_at: Ts;
};

const iso = (t: Ts) => new Date(t).toISOString();

/** Sorted by handle, case-insensitive, people without a handle last. A foreign avatar URL comes out as null. */
export function toFriends(rows: FriendRow[], closeIds: ReadonlySet<string>, urls: StorageUrls): Friend[] {
  return rows
    .map(
      (r): Friend => ({
        id: r.friend_id,
        handle: r.handle,
        avatarUrl: urls.avatar(r.avatar_url),
        closeFriend: closeIds.has(r.friend_id),
        activeHangout:
          r.active_event_id != null && r.active_event_title != null
            ? { id: r.active_event_id, title: r.active_event_title }
            : null,
      }),
    )
    .sort((a, b) => {
      if (a.handle == null || b.handle == null) return a.handle == null ? (b.handle == null ? 0 : 1) : -1;
      const x = a.handle.toLowerCase();
      const y = b.handle.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
}

export function toRequest(r: RequestRow, urls: StorageUrls): FriendRequest {
  return {
    id: r.request_id,
    from: { id: r.requester_id, handle: r.handle, avatarUrl: urls.avatar(r.avatar_url) },
    createdAt: iso(r.created_at),
  };
}

export function toInvite(r: InviteRow): Invite {
  return {
    id: r.invite_id,
    hangout: { id: r.event_id, title: r.event_title },
    fromHandle: r.inviter_handle,
    createdAt: iso(r.created_at),
  };
}
