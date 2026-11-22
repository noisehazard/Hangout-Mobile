'use client';

import { atHandle } from '@hangout/shared';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { useSession } from '@/components/SessionProvider';

import { useChat } from './useChat';

type Props = {
  eventId: string;
  /** Only people who are going can post; everyone else who can see the hangout can read. */
  isGoing: boolean;
};

export function Chat({ eventId, isGoing }: Props) {
  const { session } = useSession();
  const { messages, send, loadOlder, hasMore, error } = useChat(eventId);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const newest = messages.at(-1)?.id;

  // Keep the latest message in view when one arrives at the bottom (not when older ones load above).
  useEffect(() => {
    const el = log.current;
    if (el && newest) el.scrollTop = el.scrollHeight;
  }, [newest]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    if (await send(body)) setDraft('');
    setSending(false);
  }

  return (
    <>
      <h2>Chat</h2>
      {hasMore && messages.length > 0 && (
        <button type="button" className="btn-ghost btn-small chat-older" onClick={() => void loadOlder()}>
          Load earlier messages
        </button>
      )}
      {messages.length === 0 ? (
        <p className="muted">No messages yet</p>
      ) : (
        <div className="chat-log" ref={log} role="log" aria-label="Messages" aria-live="polite">
          {messages.map((m) => {
            const own = m.author.id === session?.user.id;
            return (
              <div key={m.id} className={own ? 'chat-row chat-own' : 'chat-row'}>
                <div className="chat-bubble">
                  {!own && (
                    <p className="chat-author">
                      <Link href={`/user/${m.author.id}`}>{atHandle(m.author.handle)}</Link>
                    </p>
                  )}
                  <p className="chat-body">{m.body}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {isGoing ? (
        <form className="chat-composer" onSubmit={submit}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Say something…"
            aria-label="Message"
            maxLength={1000}
          />
          <button type="submit" className="btn btn-small" disabled={sending || !draft.trim()}>
            Send
          </button>
        </form>
      ) : (
        <p className="muted chat-join">Join to chat</p>
      )}
    </>
  );
}
