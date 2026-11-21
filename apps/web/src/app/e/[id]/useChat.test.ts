import { ApiError, type Message } from '@hangout/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { api, realtime } = vi.hoisted(() => ({
  api: { messages: vi.fn(), sendMessage: vi.fn() },
  realtime: { onInsert: undefined as undefined | ((row: Row) => void), unsubscribe: vi.fn() },
}));
type Row = { id: string; event_id: string; profile_id: string; body: string; created_at: string };

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/lib/realtime', () => ({
  subscribeToMessages: (_id: string, cb: (row: Row) => void) => {
    realtime.onInsert = cb;
    return realtime.unsubscribe;
  },
}));

import { useChat } from './useChat';

const EVENT = '11111111-1111-4111-8111-111111111111';
const ION = { id: '33333333-3333-4333-8333-333333333333', handle: 'ion', avatarUrl: null };
const ANA = { id: '44444444-4444-4444-8444-444444444444', handle: 'ana', avatarUrl: null };
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const msg = (n: number, author = ION, body = `m${n}`): Message => ({
  id: uid(n),
  body,
  createdAt: new Date(Date.UTC(2030, 0, 1, 12, 0, n)).toISOString(),
  author,
});
const row = (m: Message) => ({
  id: m.id,
  event_id: EVENT,
  profile_id: m.author.id,
  body: m.body,
  created_at: m.createdAt,
});
const bodies = (r: { current: { messages: Message[] } }) => r.current.messages.map((m) => m.body);

beforeEach(() => {
  api.messages.mockReset();
  api.sendMessage.mockReset();
  realtime.unsubscribe.mockReset();
  realtime.onInsert = undefined;
});
afterEach(() => vi.useRealTimers());

describe('useChat', () => {
  it('renders history in order', async () => {
    api.messages.mockResolvedValue({ messages: [msg(2), msg(1), msg(3)] });
    const { result } = renderHook(() => useChat(EVENT));
    await waitFor(() => expect(result.current.messages).toHaveLength(3));
    expect(bodies(result)).toEqual(['m1', 'm2', 'm3']);
    expect(api.messages).toHaveBeenCalledWith(EVENT);
  });

  it("doesn't duplicate a sent message that Realtime delivers too", async () => {
    api.messages.mockResolvedValue({ messages: [msg(1)] });
    const mine = msg(2, ION, 'hello');
    api.sendMessage.mockResolvedValue(mine);
    const { result } = renderHook(() => useChat(EVENT));
    await waitFor(() => expect(result.current.messages).toHaveLength(1));

    await act(() => result.current.send('hello'));
    act(() => realtime.onInsert!(row(mine)));
    expect(bodies(result)).toEqual(['m1', 'hello']);
    expect(api.messages).toHaveBeenCalledTimes(1);
  });

  it('adds a realtime message from a known author without fetching', async () => {
    api.messages.mockResolvedValue({ messages: [msg(1)] });
    const { result } = renderHook(() => useChat(EVENT));
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    act(() => realtime.onInsert!(row(msg(2))));
    expect(bodies(result)).toEqual(['m1', 'm2']);
    expect(api.messages).toHaveBeenCalledTimes(1);
  });

  it('refetches the newest page once, debounced, for an unknown author', async () => {
    api.messages.mockResolvedValueOnce({ messages: [msg(1)] });
    const { result } = renderHook(() => useChat(EVENT));
    await waitFor(() => expect(result.current.messages).toHaveLength(1));

    vi.useFakeTimers();
    api.messages.mockResolvedValue({ messages: [msg(1), msg(2, ANA), msg(3, ANA)] });
    act(() => realtime.onInsert!(row(msg(2, ANA))));
    act(() => realtime.onInsert!(row(msg(3, ANA))));
    expect(api.messages).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(api.messages).toHaveBeenCalledTimes(2);
    expect(result.current.messages.map((m) => m.author.handle)).toEqual(['ion', 'ana', 'ana']);
  });

  it('shows the API refusal verbatim when a send fails', async () => {
    api.messages.mockResolvedValue({ messages: [] });
    api.sendMessage.mockRejectedValue(new ApiError('bad_request', 'Slow down: too many messages', 400));
    const { result } = renderHook(() => useChat(EVENT));
    await waitFor(() => expect(api.messages).toHaveBeenCalled());
    await act(async () => {
      await expect(result.current.send('hi')).resolves.toBe(false);
    });
    expect(result.current.error).toBe('Slow down: too many messages');
  });

  it('loads older messages before the oldest one, skipping the repeated cursor message', async () => {
    api.messages.mockResolvedValueOnce({ messages: [msg(3), msg(4)] });
    const { result } = renderHook(() => useChat(EVENT));
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    api.messages.mockResolvedValueOnce({ messages: [msg(1), msg(2), msg(3)] });
    await act(() => result.current.loadOlder());
    expect(api.messages).toHaveBeenLastCalledWith(EVENT, msg(3).createdAt);
    expect(bodies(result)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it('unsubscribes on unmount', async () => {
    api.messages.mockResolvedValue({ messages: [] });
    const { unmount } = renderHook(() => useChat(EVENT));
    unmount();
    expect(realtime.unsubscribe).toHaveBeenCalled();
  });
});
