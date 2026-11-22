import { beforeEach, describe, expect, it, vi } from 'vitest';

const { upload, remove, getPublicUrl, from } = vi.hoisted(() => {
  const upload = vi.fn();
  const remove = vi.fn();
  const getPublicUrl = vi.fn();
  return {
    upload,
    remove,
    getPublicUrl,
    from: vi.fn(() => ({ upload, remove, getPublicUrl })),
  };
});
vi.mock('@/lib/supabase/browser', () => ({
  getBrowserSupabase: () => ({ storage: { from } }),
}));
vi.mock('./photo-upload', () => ({
  resizeToJpeg: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })),
}));

import { removeAvatar, uploadAvatar } from './avatar-upload';

describe('avatar upload', () => {
  beforeEach(() => {
    upload.mockReset().mockResolvedValue({ data: { path: 'x' }, error: null });
    remove.mockReset().mockResolvedValue({ data: [], error: null });
    getPublicUrl.mockReset().mockImplementation((p: string) => ({
      data: { publicUrl: `http://s/storage/v1/object/public/avatars/${p}` },
    }));
  });

  it('upserts <userId>/avatar.jpg in avatars and returns the public URL with ?v=<ms>', async () => {
    const url = await uploadAvatar(new File(['x'], 'a.png'), 'u1');
    expect(from).toHaveBeenCalledWith('avatars');
    const [path, , options] = upload.mock.calls[0];
    expect(path).toBe('u1/avatar.jpg');
    expect(options).toEqual({ contentType: 'image/jpeg', upsert: true });
    expect(url).toMatch(/^http:\/\/s\/storage\/v1\/object\/public\/avatars\/u1\/avatar\.jpg\?v=\d{1,15}$/);
  });

  it('throws the storage error', async () => {
    upload.mockResolvedValue({ data: null, error: new Error('denied') });
    await expect(uploadAvatar(new File(['x'], 'a.png'), 'u1')).rejects.toThrow('denied');
  });

  it('removeAvatar deletes the file', async () => {
    await removeAvatar('u1');
    expect(remove).toHaveBeenCalledWith(['u1/avatar.jpg']);
  });
});
