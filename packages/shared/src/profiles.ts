import { z } from 'zod';

import { ImageUrlSchema, PersonSchema } from './events';

export const RelationshipSchema = z.enum(['self', 'i_blocked', 'friends', 'outgoing', 'incoming', 'none']);
export type Relationship = z.infer<typeof RelationshipSchema>;

export const BIO_MAX = 160;

/** One of the hangouts a person is hosting, as listed on their profile (no location). */
export const UserHangoutSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  vibe: z.string().nullable(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  goingCount: z.number().int(),
});
export type UserHangout = z.infer<typeof UserHangoutSchema>;

// Lenient (stripping) like the other response schemas. bio and hangouts default so a
// response from an older API still parses.
export const PublicProfileSchema = z.object({
  id: z.string().uuid(),
  handle: z.string().nullable(),
  avatarUrl: ImageUrlSchema,
  verified: z.boolean(),
  memberSince: z.iso.datetime({ offset: true }).nullable(),
  mutualFriends: z.number().int(),
  relationship: RelationshipSchema,
  requestId: z.string().uuid().nullable(),
  bio: z.string().nullable().default(null),
  hangouts: z.array(UserHangoutSchema).default([]),
});
export type PublicProfile = z.infer<typeof PublicProfileSchema>;

export const BlockedUserSchema = PersonSchema;
export type BlockedUser = z.infer<typeof BlockedUserSchema>;
export const BlockedListSchema = z.object({ blocked: z.array(BlockedUserSchema) });

export const REPORT_REASONS = ['Inappropriate', 'Spam or scam', 'Safety concern'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const ReportInputSchema = z.object({
  targetType: z.enum(['user', 'event']),
  targetId: z.string().uuid(),
  reason: z.enum(REPORT_REASONS),
});
export type ReportInput = z.infer<typeof ReportInputSchema>;

export const UpdateMeInputSchema = z
  .object({
    handle: z.string().trim().min(1, 'Enter a handle').max(30, 'Handles are at most 30 characters').optional(),
    avatarUrl: z.string().nullable().optional(),
    bio: z.string().max(BIO_MAX, `Bios are at most ${BIO_MAX} characters`).nullable().optional(),
  })
  .refine((v) => v.handle !== undefined || v.avatarUrl !== undefined || v.bio !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateMeInput = z.infer<typeof UpdateMeInputSchema>;
