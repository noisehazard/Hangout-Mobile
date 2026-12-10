import { afterEach, describe, expect, it, vi } from 'vitest';
import { startKeepAwake } from './keep-awake';

describe('startKeepAwake', () => {
  afterEach(() => vi.useRealTimers());

  it('does nothing without an external URL (local, tests)', () => {
    const f = vi.fn();
    expect(startKeepAwake(undefined, { fetch: f })).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('pings its own /health on the interval, and stops when asked', async () => {
    vi.useFakeTimers();
    const f = vi.fn().mockResolvedValue(new Response('ok'));
    const stop = startKeepAwake('https://api.example.com/', { fetch: f, everyMs: 1000 });
    expect(f).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe('https://api.example.com/health');
    await vi.advanceTimersByTimeAsync(2000);
    expect(f).toHaveBeenCalledTimes(3);
    stop!();
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('logs a failed ping instead of throwing', async () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const f = vi.fn().mockRejectedValue(new Error('boom'));
    const stop = startKeepAwake('https://api.example.com', { fetch: f, everyMs: 1000, log });
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('boom'));
    stop!();
  });
});
