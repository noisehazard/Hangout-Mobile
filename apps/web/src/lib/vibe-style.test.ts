import { describe, expect, it } from 'vitest';

import { contrast } from '@/styles/contrast';

import { FALLBACK_STYLE, VIBE_STYLE } from './vibe-style';

describe('vibe styles', () => {
  it('keeps the ink readable on the tint for every vibe', () => {
    for (const s of [...Object.values(VIBE_STYLE), FALLBACK_STYLE]) {
      expect(contrast(s.ink, s.tint)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('has no emoji', () => {
    expect(Object.values(VIBE_STYLE).some((s) => 'emoji' in s)).toBe(false);
  });
});
