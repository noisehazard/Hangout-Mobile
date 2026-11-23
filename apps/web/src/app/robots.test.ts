import { describe, expect, it } from 'vitest';

import robots from './robots';

describe('crawling', () => {
  it('allows the public pages and disallows the per-user ones', () => {
    expect(robots().rules).toEqual({
      userAgent: '*',
      allow: ['/', '/e/'],
      disallow: ['/create', '/e/*/edit', '/admin'],
    });
  });
});
