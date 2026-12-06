import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { LOCAL_SUPABASE_URL } from './helpers/local-env';
import { closeSeed, createUser, deleteSeededUsers, localApiKey, setBanned, type SeededUser } from './helpers/seed';

// Straight to the local Storage API, the way the apps upload: with the user's own session.
const uploaded: string[] = [];

async function upload(
  user: SeededUser,
  bucket: 'event-photos' | 'avatars',
  path: string,
  body: Uint8Array = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
  contentType = 'image/jpeg',
): Promise<number> {
  const res = await fetch(`${LOCAL_SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    headers: {
      apikey: await localApiKey('anon'),
      Authorization: `Bearer ${user.token}`,
      'Content-Type': contentType,
    },
    body: body as BodyInit,
  });
  await res.text();
  if (res.ok) uploaded.push(`${bucket}/${path}`);
  return res.status;
}

const name = () => `${Date.now()}-${randomBytes(4).toString('hex')}.jpg`;
const ok = (s: number) => s >= 200 && s < 300;

afterAll(async () => {
  const key = await localApiKey('service_role');
  for (const bucket of ['event-photos', 'avatars']) {
    const prefixes = uploaded.filter((p) => p.startsWith(`${bucket}/`)).map((p) => p.slice(bucket.length + 1));
    if (prefixes.length === 0) continue;
    await fetch(`${LOCAL_SUPABASE_URL}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes }),
    });
  }
  await deleteSeededUsers();
  await closeSeed();
});

describe('event-photos storage rules', () => {
  it('a verified user uploads into their own folder', async () => {
    const u = await createUser({ verified: true });
    expect(ok(await upload(u, 'event-photos', `${u.id}/${name()}`))).toBe(true);
  });

  it('refuses the bucket root and someone else\'s folder', async () => {
    const u = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    expect(ok(await upload(u, 'event-photos', name()))).toBe(false);
    expect(ok(await upload(u, 'event-photos', `${other.id}/${name()}`))).toBe(false);
  });

  it('refuses anonymous guests and banned accounts', async () => {
    const guest = await createUser({ verified: false });
    expect(ok(await upload(guest, 'event-photos', `${guest.id}/${name()}`))).toBe(false);
    const banned = await createUser({ verified: true });
    await setBanned(banned, true);
    expect(ok(await upload(banned, 'event-photos', `${banned.id}/${name()}`))).toBe(false);
  });

  it('takes JPEGs only, at most 5 MB, on both buckets', async () => {
    const u = await createUser({ verified: true });
    expect(ok(await upload(u, 'event-photos', `${u.id}/${name()}`, new Uint8Array([60, 104]), 'text/html'))).toBe(false);
    expect(ok(await upload(u, 'event-photos', `${u.id}/${name()}`, new Uint8Array(5 * 1024 * 1024 + 1)))).toBe(false);
    expect(ok(await upload(u, 'avatars', `${u.id}/avatar.jpg`, new Uint8Array([60, 104]), 'image/svg+xml'))).toBe(false);
    expect(ok(await upload(u, 'avatars', `${u.id}/avatar.jpg`))).toBe(true);
  });
});
