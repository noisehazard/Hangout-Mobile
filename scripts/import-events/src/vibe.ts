import { VIBES, type Vibe } from '@hangout/shared';

export type { Vibe };

export type SourceKind = 'luma_ics' | 'afisha' | 'iticket' | 'fest';

/** Listing categories (afisha, iticket and fest.md path segments) that mean music or sport. */
const MUSIC = new Set(['concerte', 'party', 'concert', 'festival']);
const SPORTS = new Set(['sport-events', 'sport']);

/**
 * A listing site's event gets its vibe from its category (and, from the schema.org type, Music for
 * a MusicEvent or Festival); anything else is Chill. A calendar (Luma) uses its source's default.
 */
export function vibeFor(
  source: { kind: SourceKind; default_theme: string },
  category: string | null,
  schemaType: string | null = null,
): Vibe {
  if (source.kind !== 'luma_ics') {
    if (schemaType === 'MusicEvent' || schemaType === 'Festival' || (category && MUSIC.has(category))) return 'Music';
    if (schemaType === 'SportsEvent' || (category && SPORTS.has(category))) return 'Sports';
    return 'Chill';
  }
  const theme = (VIBES as readonly string[]).find((v) => v === source.default_theme);
  if (!theme) throw new Error(`default_theme "${source.default_theme}" is not a valid vibe`);
  return theme as Vibe;
}
