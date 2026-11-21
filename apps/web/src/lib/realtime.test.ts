import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  const order: string[] = [];
  const client = {
    auth: { getSession: vi.fn() },
    realtime: { setAuth: vi.fn(async () => void order.push('setAuth')) },
    channel: vi.fn(() => (order.push('channel'), channel)),
    removeChannel: vi.fn(),
  };
  return { channel, client, order };
});
vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => h.client }));

import { subscribeToMessages } from './realtime';

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  h.channel.on.mockReturnValue(h.channel);
  h.channel.subscribe.mockReturnValue(h.channel);
  h.client.channel.mockImplementation(() => (h.order.push('channel'), h.channel));
  h.client.realtime.setAuth.mockImplementation(async () => void h.order.push('setAuth'));
  h.order.length = 0;
  h.channel.on.mockClear();
  h.client.channel.mockClear();
  h.client.removeChannel.mockClear();
  h.client.realtime.setAuth.mockClear();
  h.client.auth.getSession.mockResolvedValue({ data: { session: { access_token: 'jwt-1' } } });
});

describe('subscribeToMessages', () => {
  it("authorises the socket with the user's token, then listens to this event's inserts", async () => {
    const onInsert = vi.fn();
    subscribeToMessages('evt-1', onInsert);
    await flush();
    expect(h.client.realtime.setAuth).toHaveBeenCalledWith('jwt-1');
    expect(h.order).toEqual(['setAuth', 'channel']);
    const [kind, filter, handler] = h.channel.on.mock.calls[0];
    expect(kind).toBe('postgres_changes');
    expect(filter).toEqual({ event: 'INSERT', schema: 'public', table: 'messages', filter: 'event_id=eq.evt-1' });
    handler({ new: { id: 'a' } });
    expect(onInsert).toHaveBeenCalledWith({ id: 'a' });
  });

  it('removes the channel on unsubscribe, and never subscribes if stopped first', async () => {
    subscribeToMessages('evt-1', vi.fn())();
    await flush();
    expect(h.client.channel).not.toHaveBeenCalled();

    const stop = subscribeToMessages('evt-1', vi.fn());
    await flush();
    stop();
    expect(h.client.removeChannel).toHaveBeenCalledWith(h.channel);
  });

  it('does not subscribe without a session', async () => {
    h.client.auth.getSession.mockResolvedValue({ data: { session: null } });
    subscribeToMessages('evt-1', vi.fn());
    await flush();
    expect(h.client.channel).not.toHaveBeenCalled();
  });
});
