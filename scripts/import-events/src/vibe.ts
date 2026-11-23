import { VIBES, type Vibe } from '@hangout/shared';

export type { Vibe };

export function vibeFor(
  source: { kind: 'luma_ics' | 'afisha'; default_theme: string },
  category: string | null,
): Vibe {
  if (source.kind === 'afisha') {
    if (category === 'concerte' || category === 'party') return 'Music';
    if (category === 'sport-events') return 'Sports';
    return 'Chill';
  }
  const theme = (VIBES as readonly string[]).find((v) => v === source.default_theme);
  if (!theme) throw new Error(`default_theme "${source.default_theme}" is not a valid vibe`);
  return theme as Vibe;
}
