// Event photos go straight to Supabase Storage with the user's session, like the app (apps/mobile/src/lib/storage.ts):
// bucket `event-photos`, path `<user id>/<ms>-<8 chars>.jpg`. Storage only accepts uploads into your own folder
// (migration 0035). The API then only accepts that bucket's public URL.
import { getBrowserSupabase } from './supabase/browser';

const BUCKET = 'event-photos';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Eight random [a-z0-9] characters; always eight, unlike the app's `Math.random().toString(36).slice(2, 10)`. */
function random8(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export function photoObjectPath(userId: string): string {
  return `${userId}/${Date.now()}-${random8()}.jpg`;
}

/** The size that fits inside `maxEdge` on the long side, keeping the aspect ratio; never larger than the original. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Re-encodes a picked image as a JPEG at most `maxEdge` px on its long side. Drawing through an <img> applies the
 * EXIF orientation and drops the rest of the metadata (including GPS). Rejects when the browser can't decode the
 * file (for example HEIC outside Safari).
 */
export async function resizeToJpeg(file: File, maxEdge = 1600, quality = 0.8): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.fillStyle = '#fff'; // JPEG has no transparency; transparent PNG areas become white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))), 'image/jpeg', quality),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Uploads a JPEG and returns its public URL. */
export async function uploadEventPhoto(blob: Blob): Promise<string> {
  const supabase = getBrowserSupabase();
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) throw new Error('Sign in to add a photo');
  const storage = supabase.storage.from(BUCKET);
  const path = photoObjectPath(userId);
  const { error } = await storage.upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return storage.getPublicUrl(path).data.publicUrl;
}
