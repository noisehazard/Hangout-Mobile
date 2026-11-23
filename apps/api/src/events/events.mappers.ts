import type { EventCard, EventDetail, Person } from '@hangout/shared';
import type { StorageUrls } from '../common/storage-url';

/** A row of nearby_events / get_event / get_event_by_link / my_events. */
export type EventRow = {
  id: string;
  host_id: string;
  host_handle: string | null;
  title: string;
  description: string | null;
  theme: string | null;
  photo_url: string | null;
  latitude: number | string;
  longitude: number | string;
  open_to_strangers: boolean;
  starts_at: Date | string;
  ends_at: Date | string;
  attendee_count: number | string;
  location_name: string | null;
  friends_going: number | string;
  location_precision: string;
  approximate: boolean;
  visibility: 'public' | 'friends' | 'private';
};

const iso = (v: Date | string) => new Date(v).toISOString();

/** Photo and avatar URLs that aren't this project's storage URLs come out as null. */
export function toEventCard(r: EventRow, hostAvatarUrl: string | null, urls: StorageUrls): EventCard {
  return {
    id: r.id,
    title: r.title,
    vibe: r.theme,
    photoUrl: urls.photo(r.photo_url),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    goingCount: Number(r.attendee_count),
    business: null,
    source: null, // filled in by withSources
    host: { id: r.host_id, handle: r.host_handle, avatarUrl: urls.avatar(hostAvatarUrl) },
    approximate: r.approximate,
    visibility: r.visibility,
    friendsGoing: Number(r.friends_going),
    locationName: r.location_name,
  };
}

export function toEventDetail(
  r: EventRow,
  hostAvatarUrl: string | null,
  attendees: Person[],
  callerId: string | null,
  linkToken: string | null,
  urls: StorageUrls,
): EventDetail {
  return {
    ...toEventCard(r, hostAvatarUrl, urls),
    description: r.description ?? '',
    attendees: attendees.map((a) => ({ ...a, avatarUrl: urls.avatar(a.avatarUrl) })),
    isHost: callerId !== null && r.host_id === callerId,
    isGoing: callerId !== null && attendees.some((a) => a.id === callerId),
    linkToken,
    precision: r.location_precision === 'exact' ? 'exact' : 'approx',
  };
}
