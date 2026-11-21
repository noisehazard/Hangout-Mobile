/*
 * Public URLs of this project's Supabase Storage buckets.
 *
 * Event photos and avatars are stored as plain URL strings that clients render as images, so a
 * row pointing anywhere else (written before validation existed, or straight to the table by
 * the phone app) would make every viewer's browser fetch from a third party. Writes are checked
 * with `storageObjectHref`; reads go through `storageUrls` and drop anything that fails.
 */

export type StorageBucket = 'event-photos' | 'avatars';

/** Spaces and control characters (the URL parser silently strips tabs and newlines). */
export function hasControlOrSpace(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f) return true;
  }
  return false;
}

/**
 * The URL's normalized form if it is a plain file under this project's `bucket`, else null.
 * Checked on the raw string, because `new URL()` would silently resolve `..`.
 */
export function storageObjectHref(raw: string, supabaseUrl: string, bucket: StorageBucket): string | null {
  if (hasControlOrSpace(raw)) return null;
  let origin: string;
  let url: URL;
  try {
    origin = new URL(supabaseUrl).origin;
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.origin !== origin || !raw.startsWith(`${origin}/`)) return null;
  const path = raw.slice(origin.length);
  if (/[\\?#]|%2f|%5c/i.test(path)) return null;
  let segments: string[];
  try {
    segments = path.split('/').map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  if (segments.some((p) => p === '.' || p === '..' || p.includes('/') || p.includes('\\'))) return null;
  const prefix = `/storage/v1/object/public/${bucket}/`;
  const decoded = segments.join('/');
  if (!decoded.startsWith(prefix) || decoded.length === prefix.length) return null;
  // The stored value must be exactly what was validated.
  return url.href === raw ? url.href : null;
}

/**
 * Read-side check: the stored value if it is this project's public URL for `bucket`, else null.
 * Avatars may carry the phone app's `?v=<digits>` cache-buster; nothing else may have a query.
 */
export function readableStorageUrl(
  raw: string | null | undefined,
  supabaseUrl: string,
  bucket: StorageBucket,
): string | null {
  if (typeof raw !== 'string') return null;
  let base = raw;
  if (bucket === 'avatars') {
    const m = /^([^?]*)\?v=\d{1,20}$/.exec(raw);
    if (m) base = m[1];
  }
  return storageObjectHref(base, supabaseUrl, bucket) === null ? null : raw;
}

export type StorageUrls = {
  photo: (raw: string | null | undefined) => string | null;
  avatar: (raw: string | null | undefined) => string | null;
};

/** Read-side checkers bound to one Supabase project URL. */
export function storageUrls(supabaseUrl: string): StorageUrls {
  return {
    photo: (raw) => readableStorageUrl(raw, supabaseUrl, 'event-photos'),
    avatar: (raw) => readableStorageUrl(raw, supabaseUrl, 'avatars'),
  };
}
