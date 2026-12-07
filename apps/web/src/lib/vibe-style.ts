import type { Vibe } from '@hangout/shared';

/** A vibe's stamp: a pale paper tint with a dark ink of the same hue (4.5:1 or better, checked in the test). */
export type VibeStyle = { tint: string; ink: string };

export const VIBE_STYLE: Record<Vibe, VibeStyle> = {
  Music: { tint: '#F3DED5', ink: '#7D2C1C' },
  Drinks: { tint: '#F6E7C4', ink: '#6A4A10' },
  Food: { tint: '#F6E7C4', ink: '#6A4A10' },
  Coffee: { tint: '#EFE3D3', ink: '#5C3B1E' },
  Chill: { tint: '#E5E9D6', ink: '#3F4A24' },
  Sports: { tint: '#DDE5EE', ink: '#2F4A63' },
};

/** For hangouts without a (known) vibe. */
export const FALLBACK_STYLE: VibeStyle = { tint: '#EFE7D8', ink: '#221C17' };

export function vibeStyle(vibe: string | null | undefined): VibeStyle {
  return (vibe && VIBE_STYLE[vibe as Vibe]) || FALLBACK_STYLE;
}
