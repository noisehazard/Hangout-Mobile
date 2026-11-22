import { type StarIO, toggleStar } from './closeFriendStar';

function harness(overrides: Partial<StarIO> = {}) {
  const shown = new Map<string, boolean>();
  const io: StarIO = {
    add: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
    apply: jest.fn((id: string, on: boolean) => void shown.set(id, on)),
    onPendingChange: jest.fn(),
    onAdded: jest.fn(),
    onError: jest.fn(),
    ...overrides,
  };
  return { io, shown, pending: new Set<string>() };
}

describe('toggleStar', () => {
  it('stars optimistically and calls add, then reports added', async () => {
    const { io, shown, pending } = harness();
    await expect(toggleStar(pending, 'f1', false, io)).resolves.toBe('done');
    expect(io.add).toHaveBeenCalledWith('f1');
    expect(io.onAdded).toHaveBeenCalledTimes(1);
    expect(shown.get('f1')).toBe(true);
    expect(pending.size).toBe(0);
  });

  it('rolls back and reports the error when the server refuses', async () => {
    const err = new Error('Not your friend any more');
    const { io, shown, pending } = harness({ add: jest.fn().mockRejectedValue(err) });
    await expect(toggleStar(pending, 'f1', false, io)).resolves.toBe('failed');
    expect(io.apply).toHaveBeenNthCalledWith(1, 'f1', true);
    expect(io.apply).toHaveBeenNthCalledWith(2, 'f1', false);
    expect(shown.get('f1')).toBe(false);
    expect(io.onError).toHaveBeenCalledWith(err);
    expect(io.onAdded).not.toHaveBeenCalled();
    expect(pending.size).toBe(0);
  });

  it('unstarring calls remove and rolls back to on if it fails', async () => {
    const { io, shown, pending } = harness({ remove: jest.fn().mockRejectedValue(new Error('x')) });
    await toggleStar(pending, 'f1', true, io);
    expect(io.remove).toHaveBeenCalledWith('f1');
    expect(shown.get('f1')).toBe(true);
  });

  it('ignores a second tap for the same friend while the first is in flight', async () => {
    let finish: () => void = () => {};
    const add = jest.fn((id: string) =>
      id === 'f1' ? new Promise<void>((resolve) => (finish = resolve)) : Promise.resolve(),
    );
    const { io, pending } = harness({ add });
    const first = toggleStar(pending, 'f1', false, io);
    expect(io.onPendingChange).toHaveBeenLastCalledWith(new Set(['f1']));
    await expect(toggleStar(pending, 'f1', true, io)).resolves.toBe('skipped');
    expect(add).toHaveBeenCalledTimes(1);
    expect(io.remove).not.toHaveBeenCalled();
    // Another friend is not held up.
    await toggleStar(pending, 'f2', false, io);
    expect(add).toHaveBeenCalledTimes(2);
    finish();
    await expect(first).resolves.toBe('done');
    expect(io.onPendingChange).toHaveBeenLastCalledWith(new Set());
  });
});
