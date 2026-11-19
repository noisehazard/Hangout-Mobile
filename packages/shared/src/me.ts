import { z } from 'zod';

export const MeSchema = z.object({
  id: z.string().uuid(),
  handle: z.string().nullable(),
  verified: z.boolean(),
  isAdmin: z.boolean(),
  avatarUrl: z.string().url().nullable(),
  isAnonymous: z.boolean(),
});
export type Me = z.infer<typeof MeSchema>;
