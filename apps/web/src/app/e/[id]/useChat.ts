import type { Message } from '@hangout/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { subscribeToMessages } from '@/lib/realtime';

const REFETCH_DELAY_MS = 300;

/** Adds `incoming` to `list`, one entry per id, oldest first. */
function merge(list: Message[], incoming: Message[]): Message[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1));
}

/**
 * A hangout's chat: history and sending go through the API; new messages arrive over Realtime (under the
 * visitor's own row-level security). Never reads `profiles` from the browser: an author we haven't seen
 * yet is resolved by refetching the newest page once. State is per event: mount it with `key={eventId}`.
 */
export function useChat(eventId: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const known = useRef(new Map<string, Message>()); // by id, for the author and duplicate checks
  const authors = useRef(new Map<string, Message['author']>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(true);

  const add = useCallback((incoming: Message[]) => {
    for (const m of incoming) {
      known.current.set(m.id, m);
      authors.current.set(m.author.id, m.author);
    }
    setMessages((list) => merge(list, incoming));
  }, []);

  useEffect(() => {
    live.current = true;

    api.messages(eventId).then(
      ({ messages: page }) => {
        if (!live.current) return;
        add(page);
        setHasMore(page.length > 0);
      },
      (e) => live.current && setError(errorMessage(e, "Couldn't load the chat. Try again.")),
    );

    const refetchNewest = () => {
      timer.current = undefined;
      api.messages(eventId).then(
        ({ messages: page }) => live.current && add(page),
        () => undefined, // the next message or a reload will catch up
      );
    };

    const unsubscribe = subscribeToMessages(eventId, (row) => {
      if (!live.current || known.current.has(row.id)) return;
      const author = authors.current.get(row.profile_id);
      if (author) {
        add([{ id: row.id, body: row.body, createdAt: row.created_at, author }]);
      } else if (timer.current === undefined) {
        timer.current = setTimeout(refetchNewest, REFETCH_DELAY_MS);
      }
    });

    return () => {
      live.current = false;
      clearTimeout(timer.current);
      timer.current = undefined;
      unsubscribe();
    };
  }, [eventId, add]);

  /** Resolves true when the message was sent. A failure sets `error` to the API's own words. */
  const send = useCallback(
    async (body: string): Promise<boolean> => {
      setError(null);
      try {
        add([await api.sendMessage(eventId, body)]);
        return true;
      } catch (e) {
        setError(errorMessage(e, "Couldn't send that. Try again."));
        return false;
      }
    },
    [eventId, add],
  );

  const loadOlder = useCallback(async () => {
    const oldest = [...known.current.values()].reduce<Message | undefined>(
      (a, m) => (!a || Date.parse(m.createdAt) < Date.parse(a.createdAt) ? m : a),
      undefined,
    );
    if (!oldest) return;
    setError(null);
    try {
      // The cursor is inclusive, so the page repeats `oldest`; merging by id absorbs it.
      const { messages: page } = await api.messages(eventId, oldest.createdAt);
      if (!live.current) return;
      const fresh = page.filter((m) => !known.current.has(m.id));
      add(page);
      setHasMore(fresh.length > 0);
    } catch (e) {
      if (live.current) setError(errorMessage(e, "Couldn't load earlier messages. Try again."));
    }
  }, [eventId, add]);

  return { messages, send, loadOlder, hasMore, error };
}
