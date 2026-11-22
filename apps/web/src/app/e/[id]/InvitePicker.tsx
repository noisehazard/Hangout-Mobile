'use client';

import type { Friend } from '@hangout/shared';
import { useEffect, useState } from 'react';

import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

type Props = { eventId: string; onClose: () => void };

/** A dialog listing the viewer's friends, each with an Invite button. */
export function InvitePicker({ eventId, onClose }: Props) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [invited, setInvited] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.friends().then(
      (r) => live && setFriends(r.friends),
      (e) => live && setLoadError(errorMessage(e, "Couldn't load your friends. Try again.")),
    );
    return () => {
      live = false;
    };
  }, []);

  async function invite(friend: Friend) {
    setPending(friend.id);
    setError(null);
    try {
      await api.inviteFriend(eventId, friend.id);
      setInvited((s) => new Set(s).add(friend.id));
    } catch (e) {
      setError(errorMessage(e, "Couldn't send the invite. Try again."));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="invite-title">
        <button type="button" className="dialog-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2 id="invite-title">Invite friends</h2>
        {loadError ? (
          <p className="error" role="alert">
            {loadError}
          </p>
        ) : !friends ? (
          <p className="muted" role="status">
            Loading…
          </p>
        ) : friends.length === 0 ? (
          <p className="muted">You have no friends to invite yet.</p>
        ) : (
          <ul className="hangout-people">
            {friends.map((f) => (
              <li key={f.id}>
                <span>{f.handle ? `@${f.handle}` : 'A member'}</span>
                {invited.has(f.id) ? (
                  <small className="muted">Invited</small>
                ) : (
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={pending === f.id}
                    onClick={() => void invite(f)}
                  >
                    Invite
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
