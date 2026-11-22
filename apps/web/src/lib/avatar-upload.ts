// Avatars go to Supabase Storage with the user's session, like the app: bucket `avatars`, path `<userId>/avatar.jpg`.
// The API only accepts that exact public URL (with a `?v=` cache buster) as the user's avatar.
import { resizeToJpeg } from './photo-upload';
import { getBrowserSupabase } from './supabase/browser';

const BUCKET = 'avatars';
const objectPath = (userId: string) => `${userId}/avatar.jpg`;

/** Resizes to a JPEG (512 px long side), uploads over any previous avatar and returns the URL to save. */
export async function uploadAvatar(file: File, userId: string): Promise<string> {
  const blob = await resizeToJpeg(file, 512);
  const storage = getBrowserSupabase().storage.from(BUCKET);
  const { error } = await storage.upload(objectPath(userId), blob, {
    contentType: 'image/jpeg',
    upsert: true,
  });
  if (error) throw error;
  return `${storage.getPublicUrl(objectPath(userId)).data.publicUrl}?v=${Date.now()}`;
}

export async function removeAvatar(userId: string): Promise<void> {
  const { error } = await getBrowserSupabase()
    .storage.from(BUCKET)
    .remove([objectPath(userId)]);
  if (error) throw error;
}
