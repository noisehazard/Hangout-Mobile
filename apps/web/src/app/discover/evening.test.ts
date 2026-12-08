import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { contrast } from '@/styles/contrast';

const css = readFileSync(join(__dirname, 'evening.css'), 'utf8');
const t: Record<string, string> = {};
for (const m of css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) t[m[1]] = m[2].toLowerCase();

describe('Evening glow tokens', () => {
  it('meets WCAG AA contrast', () => {
    for (const bg of [t['color-bg'], t['color-card'], t['color-bg-element']]) {
      expect(contrast(t['color-text'], bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['color-text-muted'], bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['color-accent'], bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t['color-on-accent'], t['color-accent-strong'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-on-accent'], t['color-success'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-border-strong'], t['color-card'])).toBeGreaterThanOrEqual(3);
    expect(contrast(t['color-border-strong'], t['color-bg'])).toBeGreaterThanOrEqual(3);
  });
});
