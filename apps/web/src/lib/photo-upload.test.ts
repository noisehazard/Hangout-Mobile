import { beforeEach, describe, expect, it, vi } from 'vitest';

const { upload, getPublicUrl, from } = vi.hoisted(() => {
  const upload = vi.fn();
  const getPublicUrl = vi.fn();
  return { upload, getPublicUrl, from: vi.fn(() => ({ upload, getPublicUrl })) };
});
vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ storage: { from } }) }));

import { fitWithin, photoObjectPath, uploadEventPhoto } from './photo-upload';

const PUBLIC = 'http://127.0.0.1:54321/storage/v1/object/public/event-photos/';

describe('photoObjectPath', () => {
  it('is a bucket-root name like the app: <ms>-<8 chars>.jpg', () => {
    for (let i = 0; i < 50; i++) expect(photoObjectPath()).toMatch(/^\d+-[a-z0-9]{8}\.jpg$/);
  });
});

describe('uploadEventPhoto', () => {
  beforeEach(() => {
    upload.mockResolvedValue({ data: { path: 'x' }, error: null });
    getPublicUrl.mockImplementation((path: string) => ({ data: { publicUrl: PUBLIC + path } }));
  });

  it('uploads a new JPEG to event-photos at the bucket root and returns its public URL', async () => {
    const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
    const url = await uploadEventPhoto(blob);

    expect(from).toHaveBeenCalledWith('event-photos');
    expect(upload).toHaveBeenCalledTimes(1);
    const [path, body, options] = upload.mock.calls[0];
    expect(path).toMatch(/^\d+-[a-z0-9]{8}\.jpg$/);
    expect(body).toBe(blob);
    expect(options).toEqual({ contentType: 'image/jpeg', upsert: false });
    expect(url).toBe(PUBLIC + path);
  });

  it('throws the storage error instead of returning a URL for a file that is not there', async () => {
    upload.mockResolvedValue({ data: null, error: new Error('new row violates row-level security policy') });
    await expect(uploadEventPhoto(new Blob(['x']))).rejects.toThrow(/row-level security/);
    expect(getPublicUrl).not.toHaveBeenCalled();
  });
});

describe('fitWithin', () => {
  it('scales the long edge down to the limit and keeps the aspect ratio', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(1000, 3000, 1600)).toEqual({ width: 533, height: 1600 });
  });

  it('never scales a small photo up', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});
