/**
 * One close-friend star tap: flip it optimistically, call the server, roll back on failure.
 * While a request for a friend is in flight, further taps for that friend are ignored, so two
 * requests can't land out of order and leave the star showing the opposite of the server.
 * Pure: no React.
 */
export type StarIO = {
  add: (id: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  /** Show the star as on or off. */
  apply: (id: string, on: boolean) => void;
  /** The set of friends with a request in flight changed. */
  onPendingChange: (pending: ReadonlySet<string>) => void;
  onAdded: () => void;
  onError: (e: unknown) => void;
};

export type StarResult = 'skipped' | 'done' | 'failed';

export async function toggleStar(
  pending: Set<string>,
  id: string,
  wasOn: boolean,
  io: StarIO,
): Promise<StarResult> {
  if (pending.has(id)) return 'skipped';
  pending.add(id);
  io.onPendingChange(new Set(pending));
  io.apply(id, !wasOn);
  try {
    if (wasOn) await io.remove(id);
    else {
      await io.add(id);
      io.onAdded();
    }
    return 'done';
  } catch (e) {
    io.apply(id, wasOn);
    io.onError(e);
    return 'failed';
  } finally {
    pending.delete(id);
    io.onPendingChange(new Set(pending));
  }
}
