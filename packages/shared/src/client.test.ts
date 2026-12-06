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
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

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

describe('hangout client methods', () => {
  const BBOX = { minLat: 46, minLng: 28, maxLat: 48, maxLng: 29 };

  it('browsePublic sends no Authorization even when a token exists', async () => {
    const { client, fetchMock } = make('abc', json({ events: [], truncated: false }));
    await client.browsePublic({ bbox: BBOX, window: 'any' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers as Record<string, string>).not.toHaveProperty('Authorization');
    expect(url).toContain('/public/events?');
    expect(url).toContain('minLat=46');
    expect(url).toContain('maxLng=29');
  });

  it('browse sends the token', async () => {
    const { client, fetchMock } = make('abc', json({ events: [], truncated: false }));
    await client.browse({ bbox: BBOX, window: 'any', vibe: 'Coffee' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc');
    expect(url).toContain('vibe=Coffee');
  });

  it('join(\'e1\',\'tok\') POSTs {"k":"tok"} as JSON', async () => {
    const { client, fetchMock } = make('abc', new Response(null, { status: 204 }));
    await client.join('e1', 'tok');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/events/e1/join');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"k":"tok"}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('error envelopes map to ApiError on hangout calls', async () => {
    const { client } = make(
      'abc',
      json({ error: { code: 'forbidden', message: 'You are banned.' } }, 403),
    );
    const err = await client.join('e1').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('You are banned.');
  });

  it('getPublicEvent sends no Authorization and URL-encodes k', async () => {
    const { client, fetchMock } = make('abc', json({}, 200));
    await client.getPublicEvent('e1', 'a b&c').catch(() => undefined);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/public/events/e1?k=a%20b%26c');
    expect(init.headers as Record<string, string>).not.toHaveProperty('Authorization');
  });

  it("join('e1') without k sends {}", async () => {
    const { client, fetchMock } = make('abc', new Response(null, { status: 204 }));
    await client.join('e1');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe('{}');
  });

  it('browsePublic tolerates an unknown field in the response', async () => {
    const card = {
      id: '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c',
      title: 'Coffee',
      vibe: null,
      photoUrl: null,
      latitude: 47,
      longitude: 28.8,
      startsAt: '2026-11-21T10:00:00Z',
      endsAt: '2026-11-21T12:00:00Z',
      goingCount: 0,
      business: null,
      newFieldFromFutureApi: 1,
    };
    const { client } = make('abc', json({ events: [card], truncated: false, extra: true }));
    const r = await client.browsePublic({ bbox: BBOX, window: 'any' });
    expect(r.events[0]?.title).toBe('Coffee');
  });

  it('getEvent tolerates an unknown field in the response', async () => {
    const person = {
      id: '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c',
      handle: null,
      avatarUrl: null,
    };
    const detail = {
      id: '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c',
      title: 'Coffee',
      vibe: null,
      photoUrl: null,
      latitude: 47,
      longitude: 28.8,
      startsAt: '2026-11-21T10:00:00Z',
      endsAt: '2026-11-21T12:00:00Z',
      goingCount: 0,
      business: null,
      host: person,
      approximate: false,
      visibility: 'public',
      friendsGoing: 0,
      locationName: null,
      description: '',
      attendees: [],
      isHost: false,
      isGoing: false,
      linkToken: null,
      precision: 'exact',
      newFieldFromFutureApi: 1,
    };
    const { client } = make('abc', json(detail));
    const r = await client.getEvent('e1');
    expect(r.title).toBe('Coffee');
  });
});

describe('friends client methods', () => {
  const ID = '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c';
  const call = (fetchMock: ReturnType<typeof vi.fn>) => {
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    return { url, method: init.method, body: init.body };
  };
  const writes: [
    string,
    (c: ReturnType<typeof createApiClient>) => Promise<void>,
    string,
    string,
    unknown?,
  ][] = [
    [
      'sendFriendRequest',
      (c) => c.sendFriendRequest('ana'),
      'POST',
      '/friends/requests',
      { handle: 'ana' },
    ],
    [
      'acceptFriendRequest',
      (c) => c.acceptFriendRequest(ID),
      'POST',
      `/friends/requests/${ID}/accept`,
    ],
    [
      'declineFriendRequest',
      (c) => c.declineFriendRequest(ID),
      'POST',
      `/friends/requests/${ID}/decline`,
    ],
    ['removeFriend', (c) => c.removeFriend(ID), 'DELETE', `/friends/${ID}`],
    ['setCloseFriend on', (c) => c.setCloseFriend(ID, true), 'PUT', `/friends/${ID}/close`],
    ['setCloseFriend off', (c) => c.setCloseFriend(ID, false), 'DELETE', `/friends/${ID}/close`],
    ['block', (c) => c.block(ID), 'PUT', `/users/${ID}/block`],
    ['unblock', (c) => c.unblock(ID), 'DELETE', `/users/${ID}/block`],
    [
      'report',
      (c) => c.report({ targetType: 'user', targetId: ID, reason: 'Spam or scam' }),
      'POST',
      '/reports',
      { targetType: 'user', targetId: ID, reason: 'Spam or scam' },
    ],
    ['acceptInvite', (c) => c.acceptInvite(ID), 'POST', `/invites/${ID}/accept`],
    ['declineInvite', (c) => c.declineInvite(ID), 'POST', `/invites/${ID}/decline`],
    [
      'inviteFriend',
      (c) => c.inviteFriend('e1', ID),
      'POST',
      '/events/e1/invites',
      { friendId: ID },
    ],
  ];

  it.each(writes)('%s hits its method and path', async (_n, run, method, path, body) => {
    const { client, fetchMock } = make('abc', new Response(null, { status: 204 }));
    await run(client);
    const c = call(fetchMock);
    expect(c.method).toBe(method);
    expect(c.url).toBe(`https://api.test${path}`);
    expect(c.body).toBe(body === undefined ? undefined : JSON.stringify(body));
  });

  it('reads friends, requests and invites', async () => {
    const f = make('abc', json({ friends: [] }));
    expect(await f.client.friends()).toEqual({ friends: [] });
    expect(call(f.fetchMock)).toMatchObject({
      method: 'GET',
      url: 'https://api.test/friends',
    });
    const r = make('abc', json({ requests: [] }));
    expect(await r.client.friendRequests()).toEqual({ requests: [] });
    expect(call(r.fetchMock)).toMatchObject({
      method: 'GET',
      url: 'https://api.test/friends/requests',
    });
    const i = make('abc', json({ invites: [] }));
    expect(await i.client.invites()).toEqual({ invites: [] });
    expect(call(i.fetchMock)).toMatchObject({
      method: 'GET',
      url: 'https://api.test/invites',
    });
  });

  it('a 400 error envelope becomes the thrown message', async () => {
    const { client } = make(
      'abc',
      json({ error: { code: 'user_error', message: 'No such handle' } }, 400),
    );
    const err = await client.sendFriendRequest('zzz').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('No such handle');
  });
});

describe('profile client methods', () => {
  const ID = '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c';
  const call = (fetchMock: ReturnType<typeof vi.fn>) => {
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    return { url, method: init.method, body: init.body };
  };

  it('getProfile reads GET /users/:id', async () => {
    const body = {
      id: ID,
      handle: 'ana',
      avatarUrl: null,
      verified: false,
      memberSince: null,
      mutualFriends: 0,
      relationship: 'none',
      requestId: null,
    };
    const { client, fetchMock } = make('abc', json(body));
    expect(await client.getProfile(ID)).toEqual({ ...body, bio: null, hangouts: [] });
    expect(call(fetchMock)).toMatchObject({ method: 'GET', url: `https://api.test/users/${ID}` });
  });

  it('blocked reads GET /me/blocked', async () => {
    const { client, fetchMock } = make('abc', json({ blocked: [{ id: ID, handle: 'a', avatarUrl: null }] }));
    expect((await client.blocked()).blocked).toHaveLength(1);
    expect(call(fetchMock)).toMatchObject({ method: 'GET', url: 'https://api.test/me/blocked' });
  });

  it('updateMe PATCHes /me and returns the refreshed Me', async () => {
    const me = { id: ID, handle: 'new', verified: false, isAdmin: false, avatarUrl: null, isAnonymous: false, bio: 'Hi' };
    const { client, fetchMock } = make('abc', json(me));
    expect(await client.updateMe({ handle: 'new' })).toEqual(me);
    expect(call(fetchMock)).toEqual({
      method: 'PATCH',
      url: 'https://api.test/me',
      body: JSON.stringify({ handle: 'new' }),
    });
  });
});

describe('admin client methods', () => {
  const KEY = { sourceId: 'afisha', externalId: '100673' };
  const IMPORT = {
    ...KEY,
    source: 'afisha.md',
    title: 'Hamlet',
    description: null,
    vibe: 'Chill',
    locationName: 'Teatrul Satiricus',
    lat: 47.02,
    lng: 28.83,
    startsAt: '2026-11-26T16:30:00.000Z',
    endsAt: '2026-11-26T18:30:00.000Z',
    url: 'http://afisha.md/event/1',
  };

  it('adminImports reads GET /admin/imports and drops a non-https link', async () => {
    const { client, fetchMock } = make('abc', json({ imports: [IMPORT] }));
    const { imports } = await client.adminImports();
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[0]).toBe('https://api.test/admin/imports');
    expect(imports[0]?.title).toBe('Hamlet');
    expect(imports[0]?.url).toBeNull();
  });

  it('adminApproveImport POSTs the key as the body and returns the hangout id', async () => {
    const id = '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c';
    const { client, fetchMock } = make('abc', json({ id }));
    expect(await client.adminApproveImport(KEY)).toEqual({ id });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/admin/imports/approve');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(KEY);
  });

  it('adminRemoveEvent DELETEs /admin/events/:id', async () => {
    const { client, fetchMock } = make('abc', new Response(null, { status: 204 }));
    await client.adminRemoveEvent('e1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/admin/events/e1');
    expect(init.method).toBe('DELETE');
  });

  it('a 403 becomes ApiError forbidden', async () => {
    const { client } = make('abc', json({ error: { code: 'forbidden', message: 'Admins only' } }, 403));
    const err = await client.adminReports().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('forbidden');
  });
});
