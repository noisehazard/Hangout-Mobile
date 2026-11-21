/**
 * A hangout's share link: `/e/<id>?k=<token>`, the same path and encoding as the app's eventShareUrl
 * (apps/mobile/src/lib/links.ts). The web builds it on its own origin (spec §5.6).
 */
export function eventShareUrl(origin: string, eventId: string, token?: string | null): string {
  const base = `${origin.replace(/\/+$/, '')}/e/${encodeURIComponent(eventId)}`;
  return token ? `${base}?k=${encodeURIComponent(token)}` : base;
}
