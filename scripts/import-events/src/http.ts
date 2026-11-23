import { isAllowed } from './robots.js';

export interface Fetcher {
  /** The body, or null when robots.txt disallows the URL. Throws on a network error or a non-2xx status. */
  get(url: string): Promise<string | null>;
}

export interface PoliteFetcherOptions {
  userAgent: string;
  /** Minimum gap between two requests to the same host (default 2000 ms). */
  minIntervalMs?: number;
  /** Per-request timeout (default 20000 ms). */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function userAgentFor(contactUrl: string | undefined): string {
  const contact = contactUrl?.trim() || 'https://github.com/noisehazard/Hangout-Mobile';
  if (contact.includes('@')) throw new Error('IMPORTER_CONTACT_URL must be a URL, not an email address');
  return `HangoutEventImporter/1.0 (+${contact})`;
}

/**
 * One request at a time per host, at least `minIntervalMs` apart (robots.txt
 * included); robots.txt fetched once per host and obeyed for `User-agent: *`.
 */
export class PoliteFetcher implements Fetcher {
  private readonly userAgent: string;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly lastRequestAt = new Map<string, number>();
  private readonly queue = new Map<string, Promise<unknown>>();
  private readonly robots = new Map<string, Promise<string>>();
  private static readonly MAX_REDIRECTS = 5;

  constructor(opts: PoliteFetcherOptions) {
    this.userAgent = opts.userAgent;
    this.minIntervalMs = opts.minIntervalMs ?? 2000;
    this.timeoutMs = opts.timeoutMs ?? 20000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? realSleep;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((line) => console.log(line));
  }

  async get(url: string): Promise<string | null> {
    return this.getFollowing(url, 0);
  }

  /** Redirects are followed by hand, each hop through the robots check and its host's queue. */
  private async getFollowing(url: string, hops: number): Promise<string | null> {
    const u = new URL(url);
    const robotsTxt = await this.robotsFor(u);
    if (!isAllowed(robotsTxt, u.pathname + u.search)) {
      this.log(`robots.txt disallows ${url}, skipped`);
      return null;
    }
    const res = await this.request(url);
    if (res.status >= 300 && res.status < 400 && res.location) {
      if (hops >= PoliteFetcher.MAX_REDIRECTS) throw new Error(`GET ${url} -> too many redirects`);
      return this.getFollowing(new URL(res.location, url).href, hops + 1);
    }
    if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
    return res.body;
  }

  /**
   * robots.txt, once per origin per run. One that can't be read (5xx, network
   * error, too many redirects) is remembered too: nothing on that origin is fetched
   * for the rest of the run.
   */
  private robotsFor(u: URL): Promise<string> {
    let p = this.robots.get(u.origin);
    if (!p) {
      const robotsUrl = `${u.origin}/robots.txt`;
      p = this.fetchRobots(robotsUrl).catch((err: unknown) => {
        throw new Error(`${robotsUrl} failed (${(err as Error).message}); nothing on ${u.origin} is fetched this run`);
      });
      p.catch((err: Error) => this.log(err.message));
      this.robots.set(u.origin, p);
    }
    return p;
  }

  /** robots.txt itself may redirect (http to https, to www); those hops are followed, up to the same limit. */
  private async fetchRobots(robotsUrl: string): Promise<string> {
    let url = robotsUrl;
    for (let hops = 0; ; hops++) {
      const res = await this.request(url);
      if (res.ok) return res.body;
      if (res.status >= 300 && res.status < 400 && res.location && hops < PoliteFetcher.MAX_REDIRECTS) {
        url = new URL(res.location, url).href;
        continue;
      }
      if (res.status >= 400 && res.status < 500) return ''; // missing robots.txt = allowed
      throw new Error(`HTTP ${res.status}`);
    }
  }

  /** Serialised per host and spaced at least minIntervalMs apart. */
  private request(url: string): Promise<{ ok: boolean; status: number; body: string; location: string | null }> {
    const host = new URL(url).host;
    const prev = this.queue.get(host) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const last = this.lastRequestAt.get(host);
        if (last !== undefined) {
          const wait = last + this.minIntervalMs - this.now();
          if (wait > 0) await this.sleep(wait);
        }
        this.lastRequestAt.set(host, this.now());
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
        try {
          const res = await this.fetchImpl(url, {
            headers: { 'User-Agent': this.userAgent, Accept: '*/*' },
            signal: ctrl.signal,
            redirect: 'manual',
          });
          const body = await res.text();
          return { ok: res.ok, status: res.status, body, location: res.headers.get('location') };
        } finally {
          clearTimeout(timer);
        }
      });
    this.queue.set(host, next);
    return next;
  }
}
