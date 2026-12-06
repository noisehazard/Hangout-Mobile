import { z } from 'zod';

import { ImageUrlSchema } from './events';

export const MeSchema = z.object({
  id: z.string().uuid(),
  handle: z.string().nullable(),
  verified: z.boolean(),
  isAdmin: z.boolean(),
  avatarUrl: ImageUrlSchema,
  isAnonymous: z.boolean(),
  bio: z.string().nullable().default(null),
});
export type Me = z.infer<typeof MeSchema>;
