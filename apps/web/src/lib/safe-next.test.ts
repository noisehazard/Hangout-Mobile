import { describe, expect, it } from 'vitest';

import { safeNext } from './safe-next';

describe('safeNext', () => {
  it('keeps a path on this site, with its query', () => {
    expect(safeNext('/e/abc?x=1')).toBe('/e/abc?x=1');
    expect(safeNext('/')).toBe('/');
  });

  it('sends anything else home: missing, absolute, protocol-relative or backslash tricks', () => {
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'e/abc']) {
      expect(safeNext(bad)).toBe('/');
    }
  });
});
