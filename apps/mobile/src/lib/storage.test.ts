import { avatarObjectPath, photoObjectPath, withCacheBuster } from './storage';
describe('photoObjectPath', () => {
  it("builds a .jpg path in the user's folder from the given id", () => {
    expect(photoObjectPath('user-123', 'abc')).toBe('user-123/abc.jpg');
  });
  it("generates a name in the user's folder when no id given", () => {
    expect(photoObjectPath('user-123')).toMatch(/^user-123\/\d+-[a-z0-9]+\.jpg$/);
  });
});

describe('avatar storage helpers', () => {
  it('builds a per-user avatar path', () => {
    expect(avatarObjectPath('user-123')).toBe('user-123/avatar.jpg');
  });

  it('appends a cache-buster query param to the public URL', () => {
    const url = withCacheBuster('https://x.co/storage/avatars/user-123/avatar.jpg');
    expect(url).toMatch(
      /^https:\/\/x\.co\/storage\/avatars\/user-123\/avatar\.jpg\?v=\d+$/,
    );
  });
});
