// Copy of apps/mobile/src/data/vibes.ts. Keep the two lists identical.
export const VIBES = ['Drinks', 'Sports', 'Coffee', 'Music', 'Food', 'Chill'] as const;

export type Vibe = (typeof VIBES)[number];
