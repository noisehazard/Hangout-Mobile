import { describe, expect, it } from 'vitest';
import { PoliteFetcher, userAgentFor } from '../src/http.js';
import { fakeClock, fakeFetch } from './fakes.js';

const UA = 'HangoutEventImporter/1.0 (+https://github.com/noisehazard/Hangout-Mobile)';

function setup(routes: Record<string, string | number | Error>) {
  const clock = fakeClock();
  const f = fakeFetch(routes, clock.now);
  const logs: string[] = [];
  const fetcher = new PoliteFetcher({
    userAgent: UA,
    fetchImpl: f.impl,
    sleep: clock.sleep,
    now: clock.now,
    log: (l) => logs.push(l),
  });
  return { fetcher, calls: f.calls, clock, logs };
}

describe('PoliteFetcher', () => {
  it('waits at least 2000 ms between requests to the same host, not across hosts, and sends the User-Agent', async () => {
    const { fetcher, calls } = setup({
      'https://a.test/robots.txt': 'User-agent: *\nDisallow:',
      'https://a.test/1': 'one',
      'https://a.test/2': 'two',
      'https://b.test/1': 'bee',
    });
    expect(await fetcher.get('https://a.test/1')).toBe('one');
    expect(await fetcher.get('https://b.test/1')).toBe('bee');
    expect(await fetcher.get('https://a.test/2')).toBe('two');

    expect(calls.map((c) => c.url)).toEqual([
      'https://a.test/robots.txt',
      'https://a.test/1',
      'https://b.test/robots.txt',
      'https://b.test/1',
      'https://a.test/2',
    ]);
    for (const c of calls) expect(c.userAgent).toBe(UA);
    const at = (url: string) => calls.find((c) => c.url === url)!.at;
    expect(at('https://a.test/1') - at('https://a.test/robots.txt')).toBeGreaterThanOrEqual(2000);
    expect(at('https://a.test/2') - at('https://a.test/1')).toBeGreaterThanOrEqual(2000);
    // b.test did not wait for a.test.
    expect(at('https://b.test/robots.txt')).toBe(at('https://a.test/1'));
  });

  it('fetches robots.txt once per host; a disallowed URL gives null and is never fetched', async () => {
    const { fetcher, calls, logs } = setup({
      'https://a.test/robots.txt': 'User-agent: *\nDisallow: /private/',
      'https://a.test/ok': 'fine',
    });
    expect(await fetcher.get('https://a.test/private/x')).toBeNull();
    expect(await fetcher.get('https://a.test/ok')).toBe('fine');
    expect(calls.map((c) => c.url)).toEqual(['https://a.test/robots.txt', 'https://a.test/ok']);
    expect(logs.some((l) => l.includes('robots.txt disallows https://a.test/private/x'))).toBe(true);
  });

  it('treats a missing robots.txt as allowed', async () => {
    const { fetcher } = setup({ 'https://a.test/robots.txt': 404, 'https://a.test/x': 'x' });
    expect(await fetcher.get('https://a.test/x')).toBe('x');
  });

  it('throws on a non-2xx status and on a network error', async () => {
    const { fetcher } = setup({
      'https://a.test/robots.txt': '',
      'https://a.test/gone': 500,
      'https://a.test/down': new Error('ECONNRESET'),
    });
    await expect(fetcher.get('https://a.test/gone')).rejects.toThrow('HTTP 500');
    await expect(fetcher.get('https://a.test/down')).rejects.toThrow('ECONNRESET');
  });
});

describe('userAgentFor', () => {
  it('uses the contact URL, the repo by default, and refuses an email address', () => {
    expect(userAgentFor(undefined)).toBe(UA);
    expect(userAgentFor('https://hangout.example')).toBe('HangoutEventImporter/1.0 (+https://hangout.example)');
    expect(() => userAgentFor('me@example.com')).toThrow();
  });
});
