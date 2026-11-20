import { describe, expect, it } from 'vitest';

import { metadata as appMetadata } from './app/layout';
import robots from './robots';

describe('crawling', () => {
  it('robots.txt disallows the app shell but not the public pages', () => {
    expect(robots().rules).toEqual({ userAgent: '*', allow: '/', disallow: '/app' });
  });

  it('the app shell is noindex, nofollow', () => {
    expect(appMetadata.robots).toEqual({ index: false, follow: false });
  });
});
