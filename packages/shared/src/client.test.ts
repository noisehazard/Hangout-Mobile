import { describe, expect, it, vi } from 'vitest';

import { createApiClient } from './client';
import { ApiError } from './errors';

const ME = {
  id: '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c',
  handle: 'dan',
  verified: true,
  isAdmin: false,
  avatarUrl: null,
  isAnonymous: false,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function make(token: string | null, res: Response) {
  const fetchMock = vi.fn(async () => res);
  const client = createApiClient({
    baseUrl: 'https://api.test',
    getToken: async () => token,
    fetch: fetchMock as unknown as typeof fetch,
  });
  return { client, fetchMock };
}

describe('api client', () => {
  it('sends bearer token when present', async () => {
    const { client, fetchMock } = make('abc', json(ME));
    await client.getMe();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc');
  });

  it('omits Authorization when getToken returns null', async () => {
    const { client, fetchMock } = make(null, json(ME));
    await client.getMe();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers as Record<string, string>).not.toHaveProperty('Authorization');
  });

  it('maps a 400 user_error body to ApiError with the server message verbatim', async () => {
    const { client } = make(
      'abc',
      json({ error: { code: 'user_error', message: 'Verify your email first.' } }, 400),
    );
    const err = await client.getMe().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('Verify your email first.');
    expect(err.code).toBe('user_error');
    expect(err.status).toBe(400);
  });

  it('maps a non-JSON 502 to ApiError code internal', async () => {
    const { client } = make('abc', new Response('<html>Bad gateway</html>', { status: 502 }));
    const err = await client.getMe().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('internal');
    expect(err.status).toBe(502);
  });

  it('rejects a success body that fails MeSchema', async () => {
    const { client } = make('abc', json({ id: 'not-a-uuid' }));
    await expect(client.getMe()).rejects.toBeInstanceOf(ApiError);
  });

  it('deleteMe resolves on success', async () => {
    const { client, fetchMock } = make('abc', new Response(null, { status: 204 }));
    await expect(client.deleteMe()).resolves.toBeUndefined();
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('DELETE');
  });
});
