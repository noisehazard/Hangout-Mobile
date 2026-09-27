/**
 * Shared-secret gate for the functions that are invoked by Supabase itself.
 *
 * All three of these run with the service role key and are triggered by a
 * Database Webhook or a cron job, never by the app. They were deployed with
 * `--no-verify-jwt` so those triggers could reach them, which also means the
 * open internet can reach them. That is not harmless:
 *
 *   - `send-push` drains the outbox and talks to Expo on every call, so an
 *     unauthenticated caller can burn invocations and push quota at will.
 *   - `error-alert` takes a `record` straight from the request body and
 *     forwards it to the operator's Telegram, so an unauthenticated caller can
 *     put arbitrary text in the alert channel, as often as it likes, until the
 *     alerts are worthless.
 *
 * The gate is a constant-time comparison against FUNCTION_SECRET. It fails
 * closed: with no secret configured nothing gets in, because a deployment that
 * silently accepts everyone is the state this is meant to end.
 *
 * DEPLOY ORDER MATTERS. Set the secret and add the header to every trigger
 * before deploying this, or push and alerting stop until you do:
 *
 *   supabase secrets set FUNCTION_SECRET=<generated value>
 *
 * then add `x-hangout-secret: <same value>` to the HTTP headers of the
 * "notify" and "Alert on client error" Database Webhooks, and to the cron jobs
 * that call error-alert and metrics-digest.
 */

export const SECRET_HEADER = 'x-hangout-secret';

/** Length-independent comparison, so a wrong guess leaks nothing by timing. */
export function secretMatches(provided: string | null, expected: string | null): boolean {
  if (!expected || !provided) return false;
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Returns a 401 Response when the caller is not the platform, or null when the
 * request may proceed.
 */
export function rejectUnauthorised(req: Request): Response | null {
  const expected = Deno.env.get('FUNCTION_SECRET') ?? null;
  if (!expected) {
    console.error('[auth] FUNCTION_SECRET is not set; refusing every request');
  }
  if (secretMatches(req.headers.get(SECRET_HEADER), expected)) return null;

  return new Response(JSON.stringify({ error: 'unauthorised' }), {
    status: 401,
    headers: { 'content-type': 'application/json' },
  });
}
