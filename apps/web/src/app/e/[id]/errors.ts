import { ApiError } from '@hangout/shared';

/**
 * The API's own words for a refused action (P0001 messages pass through verbatim, e.g. a ban), otherwise
 * `fallback`. Server failures (5xx) and network errors get the fallback rather than "Request failed (503)."
 */
export function errorMessage(e: unknown, fallback: string): string {
  return e instanceof ApiError && e.status < 500 ? e.message : fallback;
}
