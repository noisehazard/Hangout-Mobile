import type { Vibe } from '@hangout/shared';

export type VibeStyle = { emoji: string; color: string };

// Colours and emoji from the app's vibe visuals (apps/mobile/src/components/MapIntro.tsx). The app has no entry
// for Chill (it falls back to the sparkle), so Chill gets its own calm teal here to stay distinguishable.
export const VIBE_STYLE: Record<Vibe, VibeStyle> = {
  Drinks: { emoji: '🍺', color: '#B45309' },
  Sports: { emoji: '⚽', color: '#0A7D2C' },
  Coffee: { emoji: '☕', color: '#92400E' },
  Music: { emoji: '🎵', color: '#7C3AED' },
  Food: { emoji: '🍔', color: '#C2410C' },
  Chill: { emoji: '🛋️', color: '#0E7490' },
};

/** The app's fallback for hangouts without a (known) vibe. */
export const FALLBACK_STYLE: VibeStyle = { emoji: '✨', color: '#FF385C' };

export function vibeStyle(vibe: string | null | undefined): VibeStyle {
  return (vibe && VIBE_STYLE[vibe as Vibe]) || FALLBACK_STYLE;
}
