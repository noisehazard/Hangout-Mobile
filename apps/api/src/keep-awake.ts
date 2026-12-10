/**
 * Render's free plan puts the API to sleep after ~15 minutes without inbound traffic, and the first
 * visitor after that waits up to a minute (often seeing an error). A GitHub cron was meant to ping
 * it, but GitHub ran it only about twice a day. So the API pings its own public address: the request
 * goes out through Render's edge and comes back in, which counts as inbound traffic.
 *
 * Render sets RENDER_EXTERNAL_URL on every web service; elsewhere (local, tests) this does nothing.
 */
export const KEEP_AWAKE_MS = 10 * 60 * 1000;

export function startKeepAwake(
  externalUrl: string | undefined,
  opts: { fetch?: typeof fetch; everyMs?: number; log?: (msg: string) => void } = {},
): (() => void) | null {
  if (!externalUrl) return null;
  const doFetch = opts.fetch ?? fetch;
  const log = opts.log ?? ((m: string) => console.warn(m));
  const url = `${externalUrl.replace(/\/+$/, '')}/health`;
  const timer = setInterval(() => {
    doFetch(url, { signal: AbortSignal.timeout(30_000) }).then(
      (res) => {
        if (!res.ok) log(`keep-awake: ${url} answered ${res.status}`);
      },
      (err: unknown) => log(`keep-awake: ${url} failed: ${err instanceof Error ? err.message : String(err)}`),
    );
  }, opts.everyMs ?? KEEP_AWAKE_MS);
  timer.unref();
  return () => clearInterval(timer);
}
