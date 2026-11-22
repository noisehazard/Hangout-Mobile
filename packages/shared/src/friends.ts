import { z } from 'zod';

import { PersonSchema } from './events';

const iso = () => z.iso.datetime({ offset: true });
const HangoutRefSchema = z.object({ id: z.string().uuid(), title: z.string() });

// Lenient (stripping) like the event schemas, so older clients survive added fields.
export const FriendSchema = PersonSchema.extend({
  closeFriend: z.boolean(),
  activeHangout: HangoutRefSchema.nullable(),
});
export type Friend = z.infer<typeof FriendSchema>;

export const FriendRequestSchema = z.object({
  id: z.string().uuid(),
  from: PersonSchema,
  createdAt: iso(),
});
export type FriendRequest = z.infer<typeof FriendRequestSchema>;

export const InviteSchema = z.object({
  id: z.string().uuid(),
  hangout: HangoutRefSchema,
  fromHandle: z.string().nullable(),
  createdAt: iso(),
});
export type Invite = z.infer<typeof InviteSchema>;

export const FriendsListSchema = z.object({ friends: z.array(FriendSchema) });
export const FriendRequestsListSchema = z.object({
  requests: z.array(FriendRequestSchema),
});
export const InvitesListSchema = z.object({ invites: z.array(InviteSchema) });

export const SendFriendRequestInputSchema = z.object({
  handle: z
    .string()
    .trim()
    .transform((h) => h.replace(/^@/, '').trim())
    .pipe(z.string().min(1, 'Enter a handle').max(30, 'Handles are at most 30 characters')),
});
export type SendFriendRequestInput = z.infer<typeof SendFriendRequestInputSchema>;

export const InviteFriendInputSchema = z.object({
  friendId: z.string().uuid(),
});
export type InviteFriendInput = z.infer<typeof InviteFriendInputSchema>;

/** `@handle` for use inside a sentence, or `friend` when the person has no handle yet. */
export const atHandle = (handle: string | null | undefined): string => (handle ? `@${handle}` : 'friend');
