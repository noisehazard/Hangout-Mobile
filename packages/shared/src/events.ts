import { z } from 'zod';

import { VIBES } from './vibes';

const iso = () => z.iso.datetime({ offset: true });

export const VisibilitySchema = z.enum(['public', 'friends', 'private']);
export type Visibility = z.infer<typeof VisibilitySchema>;

export const BBoxSchema = z
  .object({
    minLat: z.number().min(-90).max(90),
    minLng: z.number().min(-180).max(180),
    maxLat: z.number().min(-90).max(90),
    maxLng: z.number().min(-180).max(180),
  })
  .refine((b) => b.minLat <= b.maxLat && b.minLng <= b.maxLng, { message: 'Invalid area' });
export type BBox = z.infer<typeof BBoxSchema>;

/**
 * A photo or avatar URL in a response. An invalid value becomes null instead of failing the
 * parse, so one bad row can't break a whole list (the API already drops anything that isn't
 * this project's storage URL; this is the client's second line).
 */
export const ImageUrlSchema = z.string().url().nullable().catch(null);

export const BusinessSchema = z.object({ name: z.string(), verified: z.boolean() }).nullable();

/**
 * Where an imported hangout came from ("afisha.md", "Luma") and its original listing.
 * Null for people's own hangouts. A missing or malformed value becomes null, and a link that
 * isn't https becomes null, so older API versions and odd source data never break a parse.
 */
/**
 * The image hosts of the sites events are imported from (afisha.md's is simpalsmedia). The API
 * passes on a listing's image only from these, and the website's image proxy fetches only these.
 */
export const SOURCE_IMAGE_HOSTS = ['i.simpalsmedia.com', 'files.iticket.md', 'www.fest.md', 'fest.md'] as const;

/** The link, normalised, if it is a plain https image on one of SOURCE_IMAGE_HOSTS; else null. */
export function sourceImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const ok =
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      u.port === '' &&
      (SOURCE_IMAGE_HOSTS as readonly string[]).includes(u.hostname);
    return ok ? u.href : null;
  } catch {
    return null;
  }
}

export const EventSourceSchema = z
  .object({
    name: z.string().min(1).max(60),
    url: z.string().url().startsWith('https://').nullable().catch(null),
    /**
     * The listing's own share image, from the source site's image host (the API's allow-list).
     * Clients show it through a proxy (the website's image optimiser), never straight from the host.
     * Missing (older APIs) or malformed → null.
     */
    imageUrl: z.string().url().startsWith('https://').nullable().catch(null),
  })
  .nullable()
  .catch(null);
export type EventSource = z.infer<typeof EventSourceSchema>;

export const PersonSchema = z.object({
  id: z.guid(),
  handle: z.string().nullable(),
  avatarUrl: ImageUrlSchema,
});
export type Person = z.infer<typeof PersonSchema>;

// Response schemas are non-strict (unknown keys are stripped) so installed app versions keep
// working when the API adds fields. The *Strict variants are the exact privacy allow-list.
export const PublicEventCardSchema = z.object({
  id: z.guid(),
  title: z.string(),
  vibe: z.string().nullable(),
  photoUrl: ImageUrlSchema,
  latitude: z.number(),
  longitude: z.number(),
  startsAt: iso(),
  endsAt: iso(),
  goingCount: z.number().int(),
  business: BusinessSchema,
  source: EventSourceSchema,
});
export const PublicEventCardStrictSchema = PublicEventCardSchema.strict();
export type PublicEventCard = z.infer<typeof PublicEventCardSchema>;

export const PublicEventDetailSchema = PublicEventCardSchema.extend({
  description: z.string(),
  visibility: VisibilitySchema,
});
export const PublicEventDetailStrictSchema = PublicEventDetailSchema.strict();
export type PublicEventDetail = z.infer<typeof PublicEventDetailSchema>;

export const EventCardSchema = PublicEventCardSchema.extend({
  host: PersonSchema,
  approximate: z.boolean(),
  visibility: VisibilitySchema,
  friendsGoing: z.number().int(),
  locationName: z.string().nullable(),
});
export type EventCard = z.infer<typeof EventCardSchema>;

export const EventDetailSchema = EventCardSchema.extend({
  description: z.string(),
  attendees: z.array(PersonSchema),
  isHost: z.boolean(),
  isGoing: z.boolean(),
  // Filled only for the host.
  linkToken: z.guid().nullable(),
  /** How the host chose to show the location; lets the host's edit form prefill it. Not in the public variants. */
  precision: z.enum(['exact', 'approx']),
});
export type EventDetail = z.infer<typeof EventDetailSchema>;

export const eventListSchema = <T extends z.ZodType>(item: T) =>
  z.object({ events: z.array(item), truncated: z.boolean() });
export const PublicEventListSchema = eventListSchema(PublicEventCardSchema);
export type PublicEventList = z.infer<typeof PublicEventListSchema>;
export const EventListSchema = eventListSchema(EventCardSchema);
export type EventList = z.infer<typeof EventListSchema>;

/**
 * An imported event that isn't on the map yet (its venue has no coordinates): shown as a plain
 * list item linking to the source's own page. No host, no joining, nothing about people.
 */
export const ListingSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1).max(60),
  title: z.string().min(1),
  url: z.string().url().startsWith('https://'),
  vibe: z.string().nullable(),
  locationName: z.string().nullable(),
  startsAt: iso(),
  endsAt: iso(),
});
export type Listing = z.infer<typeof ListingSchema>;

/** One malformed item is dropped instead of failing the whole list. */
export const ListingListSchema = z.object({
  listings: z.array(z.unknown()).transform((items) =>
    items.flatMap((i) => {
      const r = ListingSchema.safeParse(i);
      return r.success ? [r.data] : [];
    }),
  ),
});
export type ListingList = z.infer<typeof ListingListSchema>;

// The mobile create form enforces no length limits of its own, so these are the brief's.
export const EventInputSchema = z
  .object({
    title: z.string().min(1).max(80),
    description: z.string().max(2000),
    vibe: z.enum(VIBES).nullable(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    locationName: z.string().max(200).nullable(),
    startsAt: iso(),
    endsAt: iso(),
    photoUrl: z.string().url().nullable(),
    precision: z.enum(['exact', 'approx']),
    visibility: VisibilitySchema,
  })
  .refine((e) => Date.parse(e.endsAt) > Date.parse(e.startsAt), {
    message: 'End time must be after the start time',
    path: ['endsAt'],
  });
export type EventInput = z.infer<typeof EventInputSchema>;

export const MessageSchema = z.object({
  id: z.guid(),
  body: z.string(),
  createdAt: iso(),
  author: PersonSchema,
});
export type Message = z.infer<typeof MessageSchema>;

export const MessageInputSchema = z.object({ body: z.string().trim().min(1).max(1000) });
export type MessageInput = z.infer<typeof MessageInputSchema>;
