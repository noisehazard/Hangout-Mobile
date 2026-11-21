import { describe, expect, it } from 'vitest';
import { readableStorageUrl, storageObjectHref, storageUrls } from './storage-url';

const SUPA = 'https://abc.supabase.co';
const PHOTOS = `${SUPA}/storage/v1/object/public/event-photos/`;
const AVATARS = `${SUPA}/storage/v1/object/public/avatars/`;

describe('storageObjectHref', () => {
  it('accepts a plain file in the named bucket only', () => {
    expect(storageObjectHref(`${PHOTOS}a.jpg`, SUPA, 'event-photos')).toBe(`${PHOTOS}a.jpg`);
    expect(storageObjectHref(`${PHOTOS}a.jpg`, SUPA, 'avatars')).toBeNull();
    expect(storageObjectHref(`${AVATARS}u/avatar.jpg`, SUPA, 'avatars')).toBe(`${AVATARS}u/avatar.jpg`);
  });

  it('rejects other hosts, traversal, queries and junk', () => {
    for (const raw of [
      'https://evil.example/x.jpg',
      'not a url',
      `${PHOTOS}../avatars/x.jpg`,
      `${PHOTOS}%2e%2e/avatars/x.jpg`,
      `${PHOTOS}a.jpg?x=1`,
      `${PHOTOS}`,
      `http://abc.supabase.co/storage/v1/object/public/event-photos/a.jpg`,
    ]) {
      expect(storageObjectHref(raw, SUPA, 'event-photos'), raw).toBeNull();
    }
  });
});

describe('readableStorageUrl', () => {
  it('nulls missing and foreign values', () => {
    expect(readableStorageUrl(null, SUPA, 'event-photos')).toBeNull();
    expect(readableStorageUrl(undefined, SUPA, 'avatars')).toBeNull();
    expect(readableStorageUrl('https://evil.example/x.jpg', SUPA, 'event-photos')).toBeNull();
    expect(readableStorageUrl('not a url', SUPA, 'avatars')).toBeNull();
  });

  it("keeps the phone app's avatar cache-buster, but no other query", () => {
    expect(readableStorageUrl(`${AVATARS}u/avatar.jpg?v=1732200000000`, SUPA, 'avatars')).toBe(
      `${AVATARS}u/avatar.jpg?v=1732200000000`,
    );
    expect(readableStorageUrl(`${AVATARS}u/avatar.jpg?v=abc`, SUPA, 'avatars')).toBeNull();
    expect(readableStorageUrl(`${AVATARS}u/avatar.jpg?track=1`, SUPA, 'avatars')).toBeNull();
    expect(readableStorageUrl(`${PHOTOS}a.jpg?v=1`, SUPA, 'event-photos')).toBeNull();
  });

  it('storageUrls binds the bucket per field', () => {
    const urls = storageUrls(SUPA);
    expect(urls.photo(`${PHOTOS}a.jpg`)).toBe(`${PHOTOS}a.jpg`);
    expect(urls.photo(`${AVATARS}u/avatar.jpg`)).toBeNull();
    expect(urls.avatar(`${AVATARS}u/avatar.jpg`)).toBe(`${AVATARS}u/avatar.jpg`);
    expect(urls.avatar(`${PHOTOS}a.jpg`)).toBeNull();
  });
});
