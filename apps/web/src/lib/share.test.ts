import { describe, expect, it } from 'vitest';

import { eventShareUrl } from './share';

describe('eventShareUrl', () => {
  it('builds /e/<id>?k=<token> on the given origin', () => {
    expect(eventShareUrl('https://x.vercel.app', 'e1', 't')).toBe('https://x.vercel.app/e/e1?k=t');
  });

  it('leaves out the token when there is none', () => {
    expect(eventShareUrl('https://x.vercel.app', 'e1')).toBe('https://x.vercel.app/e/e1');
    expect(eventShareUrl('https://x.vercel.app', 'e1', null)).toBe('https://x.vercel.app/e/e1');
  });

  it('encodes the id and token the way the app does (encodeURIComponent)', () => {
    expect(eventShareUrl('https://x.vercel.app/', 'a b/c', 't&k=1')).toBe(
      'https://x.vercel.app/e/a%20b%2Fc?k=t%26k%3D1',
    );
  });
});
