import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { contrast } from './contrast';

const css = readFileSync(join(__dirname, 'tokens.css'), 'utf8');
const tokens: Record<string, string> = {};
for (const m of css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) tokens[m[1]] = m[2].toLowerCase();

describe('design tokens', () => {
  it('uses the paper and brick palette', () => {
    expect(tokens['color-bg']).toBe('#f6f0e4');
    expect(tokens['color-accent']).toBe('#a8402a');
  });

  it('meets WCAG AA contrast', () => {
    const t = tokens;
    expect(contrast(t['color-text'], t['color-bg'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-text-muted'], t['color-bg'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-text-muted'], t['color-card'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', t['color-accent-strong'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-accent-strong'], t['color-bg'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-border-strong'], t['color-card'])).toBeGreaterThanOrEqual(3);
    expect(contrast(t['color-border-strong'], t['color-bg'])).toBeGreaterThanOrEqual(3);
    expect(contrast(t['color-text'], t['color-card'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-accent-strong'], t['color-card'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['color-success'], t['color-card'])).toBeGreaterThanOrEqual(4.5);
  });
});
