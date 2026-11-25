import { beforeEach, describe, expect, it, vi } from 'vitest';

const { upload, getPublicUrl, from, getSession } = vi.hoisted(() => {
  const upload = vi.fn();
  const getPublicUrl = vi.fn();
  return { upload, getPublicUrl, from: vi.fn(() => ({ upload, getPublicUrl })), getSession: vi.fn() };
});
vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ storage: { from }, auth: { getSession } }) }));

const UID = '11111111-2222-3333-4444-555555555555';

import { fitWithin, photoObjectPath, uploadEventPhoto } from './photo-upload';

const PUBLIC = 'http://127.0.0.1:54321/storage/v1/object/public/event-photos/';
const OWN_PATH = new RegExp(`^${UID}/\\d+-[a-z0-9]{8}\\.jpg$`);

describe('photoObjectPath', () => {
  it('is <user id>/<ms>-<8 chars>.jpg, like the app', () => {
    for (let i = 0; i < 50; i++) expect(photoObjectPath(UID)).toMatch(OWN_PATH);
  });
});

describe('uploadEventPhoto', () => {
  beforeEach(() => {
    upload.mockReset();
    getPublicUrl.mockReset();
    upload.mockResolvedValue({ data: { path: 'x' }, error: null });
    getSession.mockResolvedValue({ data: { session: { user: { id: UID } } } });
    getPublicUrl.mockImplementation((path: string) => ({ data: { publicUrl: PUBLIC + path } }));
  });

  it("uploads a new JPEG into the user's own event-photos folder and returns its public URL", async () => {
    const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
    const url = await uploadEventPhoto(blob);

    expect(from).toHaveBeenCalledWith('event-photos');
    expect(upload).toHaveBeenCalledTimes(1);
    const [path, body, options] = upload.mock.calls[0];
    expect(path).toMatch(OWN_PATH);
    expect(body).toBe(blob);
    expect(options).toEqual({ contentType: 'image/jpeg', upsert: false });
    expect(url).toBe(PUBLIC + path);
  });

  it('refuses without a session and uploads nothing', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(uploadEventPhoto(new Blob(['x']))).rejects.toThrow('Sign in to add a photo');
    expect(upload).not.toHaveBeenCalled();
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
