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
    const u = new URL(url);
    const robotsTxt = await this.robotsFor(u);
    if (!isAllowed(robotsTxt, u.pathname + u.search)) {
      this.log(`robots.txt disallows ${url}, skipped`);
      return null;
    }
    const res = await this.request(url);
    if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
    return res.body;
  }

  private robotsFor(u: URL): Promise<string> {
    let p = this.robots.get(u.origin);
    if (!p) {
      p = this.request(`${u.origin}/robots.txt`).then((res) => {
        if (res.ok) return res.body;
        if (res.status >= 400 && res.status < 500) return ''; // missing robots.txt = allowed
        throw new Error(`GET ${u.origin}/robots.txt -> HTTP ${res.status}`);
      });
      // A robots.txt that couldn't be read is asked for again next time, not cached.
      p.catch(() => this.robots.delete(u.origin));
      this.robots.set(u.origin, p);
    }
    return p;
  }

  /** Serialised per host and spaced at least minIntervalMs apart. */
  private request(url: string): Promise<{ ok: boolean; status: number; body: string }> {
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
            redirect: 'follow',
          });
          const body = await res.text();
          return { ok: res.ok, status: res.status, body };
        } finally {
          clearTimeout(timer);
        }
      });
    this.queue.set(host, next);
    return next;
  }
}
