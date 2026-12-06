import { describe, expect, it } from 'vitest';

import { LEGAL } from './legal';

describe('legal copy', () => {
  it('privacy intro names operator, address and support email', () => {
    const intro = LEGAL.privacy.find((s) => s.heading === null)!.paragraphs.join(' ');
    expect(intro).toContain('Brițchi Daniel');
    expect(intro).toContain('MD-2004 Chișinău, Moldova');
    expect(intro).toContain('dax0068@gmail.com');
  });

  it('names every provider that handles requests: Supabase, Vercel and Render', () => {
    const sharing = LEGAL.privacy.find((s) => s.heading === 'Sharing')!.paragraphs.join(' ');
    expect(sharing).toContain('Supabase');
    expect(sharing).toContain('Vercel');
    expect(sharing).toContain('Render');
    expect(sharing).toContain('IP address');
  });

  it('has the same section headings as the app', () => {
    expect(LEGAL.privacy.map((s) => s.heading).filter(Boolean)).toEqual([
      'What we collect',
      'How we use it',
      'Sharing',
      'Third parties the app contacts',
      'Location',
      'Diagnostics',
      'Retention & deletion',
      'Children',
      'Contact',
    ]);
    expect(LEGAL.terms.map((s) => s.heading).filter(Boolean)).toEqual([
      'Acceptable use',
      'Your content',
      'Safety & enforcement',
      'Disclaimer',
      'Changes & contact',
    ]);
  });

  it('contains no unresolved placeholders', () => {
    const all = [...LEGAL.privacy, ...LEGAL.terms].flatMap((s) => [s.heading ?? '', ...s.paragraphs]);
    for (const text of all) expect(text).not.toMatch(/\[[^\]]*\]|\$\{/);
  });
});
