'use client';

import './friends.css';

import { atHandle, type Friend, type FriendRequest, type Invite } from '@hangout/shared';
import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';

import { SignInRequired } from '@/components/SignInRequired';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const EXPLAINER =
  "Close friends can find your private parties on their map and join right away. Nobody is told they're on your list.";

/** A polite live region message that clears itself. */
function useToast(): [string | null, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = useCallback((next: string) => {
    clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(null), 3000);
  }, []);
  return [message, show];
}

function Avatar({ handle, url }: { handle: string | null; url: string | null }) {
  return (
    <span className="friends-avatar" aria-hidden="true">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
        <img src={url} alt="" width={40} height={40} />
      ) : (
        (handle ?? '?').slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

const byHandle = (a: Friend, b: Friend) => (a.handle ?? '').localeCompare(b.handle ?? '', undefined, { sensitivity: 'base' });

function FriendsPage() {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'close'>('all');
  const [handle, setHandle] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  // Friends whose star request is in flight: a second tap waits, so two requests can't land
  // out of order and leave the star showing the opposite of what the server has.
  const [starring, setStarring] = useState<ReadonlySet<string>>(() => new Set());
  const starringRef = useRef(new Set<string>());

  useEffect(() => {
    let live = true;
    Promise.all([api.friends(), api.friendRequests(), api.invites()]).then(
      ([f, r, i]) => {
        if (!live) return;
        setFriends(f.friends);
        setRequests(r.requests);
        setInvites(i.invites);
      },
      (e) => live && setLoadError(errorMessage(e, "Couldn't load your friends. Try again.")),
    );
    return () => {
      live = false;
    };
  }, []);

  const run = async (action: () => Promise<unknown>, fallback: string, onDone: () => void) => {
    setActionError(null);
    try {
      await action();
      onDone();
    } catch (e) {
      setActionError(errorMessage(e, fallback));
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const clean = handle.trim().replace(/^@+/, '').trim();
    if (!clean || adding) return;
    setAdding(true);
    setAddError(null);
    try {
      await api.sendFriendRequest(clean);
      setHandle('');
      showToast(`Friend request sent to @${clean}.`);
    } catch (err) {
      setAddError(errorMessage(err, "Couldn't send the request. Try again."));
    } finally {
      setAdding(false);
    }
  };

  const accept = (r: FriendRequest) =>
    run(
      () => api.acceptFriendRequest(r.id),
      "Couldn't accept the request. Try again.",
      () => {
        setRequests((list) => list.filter((x) => x.id !== r.id));
        setFriends((list) => [
          ...(list ?? []),
          { id: r.from.id, handle: r.from.handle, avatarUrl: r.from.avatarUrl, closeFriend: false, activeHangout: null },
        ]);
      },
    );

  const star = async (f: Friend) => {
    if (starringRef.current.has(f.id)) return;
    starringRef.current.add(f.id);
    setStarring(new Set(starringRef.current));
    const on = !f.closeFriend;
    const set = (value: boolean) =>
      setFriends((list) => list?.map((x) => (x.id === f.id ? { ...x, closeFriend: value } : x)) ?? null);
    setActionError(null);
    set(on);
    try {
      await api.setCloseFriend(f.id, on);
      if (on) showToast(`${atHandle(f.handle)} can now see your private parties.`);
    } catch (e) {
      set(!on);
      setActionError(errorMessage(e, "Couldn't update your close friends. Try again."));
    } finally {
      starringRef.current.delete(f.id);
      setStarring(new Set(starringRef.current));
    }
  };

  const remove = (f: Friend) => {
    if (!window.confirm(`Remove ${atHandle(f.handle)} from your friends?`)) return;
    void run(
      () => api.removeFriend(f.id),
      "Couldn't remove this friend. Try again.",
      () => setFriends((list) => list?.filter((x) => x.id !== f.id) ?? null),
    );
  };

  const dropRequest = (id: string) => setRequests((list) => list.filter((x) => x.id !== id));
  const dropInvite = (id: string) => setInvites((list) => list.filter((x) => x.id !== id));

  const shown = (friends ?? []).filter((f) => filter === 'all' || f.closeFriend).sort(byHandle);

  return (
    <main className="event-page friends">
      <h1 className="event-page-title">Friends</h1>

      <form className="friends-add" onSubmit={add}>
        <input
          className="field"
          type="text"
          aria-label="Friend handle"
          placeholder="@handle"
          autoCapitalize="none"
          autoCorrect="off"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
        />
        <button type="submit" className="btn" disabled={adding || !handle.trim()}>
          Add friend
        </button>
      </form>
      {addError && (
        <p className="friends-error" role="alert">
          {addError}
        </p>
      )}
      {actionError && (
        <p className="friends-error" role="alert">
          {actionError}
        </p>
      )}
      {loadError && (
        <p className="friends-error" role="alert">
          {loadError}
        </p>
      )}
      {friends === null && !loadError && (
        <p className="muted" role="status">
          Loading
        </p>
      )}

      {requests.length > 0 && (
        <section className="friends-section">
          <h2>Requests</h2>
          <ul className="friends-list" aria-label="Friend requests">
            {requests.map((r) => (
              <li key={r.id} className="friends-row">
                <Avatar handle={r.from.handle} url={r.from.avatarUrl} />
                <span className="friends-main">
                  <Link href={`/user/${r.from.id}`} className="friends-handle">
                    {atHandle(r.from.handle)}
                  </Link>
                </span>
                <button type="button" className="btn btn-small" onClick={() => void accept(r)}>
                  Accept
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    void run(
                      () => api.declineFriendRequest(r.id),
                      "Couldn't decline the request. Try again.",
                      () => dropRequest(r.id),
                    )
                  }
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {invites.length > 0 && (
        <section className="friends-section">
          <h2>Invites</h2>
          <ul className="friends-list" aria-label="Invites">
            {invites.map((i) => (
              <li key={i.id} className="friends-row">
                <span className="friends-main">
                  <Link href={`/e/${i.hangout.id}`} className="friends-handle">
                    {i.hangout.title}
                  </Link>
                  <span className="muted friends-sub">from {atHandle(i.fromHandle)}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() =>
                    void run(() => api.acceptInvite(i.id), "Couldn't accept the invite. Try again.", () =>
                      dropInvite(i.id),
                    )
                  }
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    void run(() => api.declineInvite(i.id), "Couldn't decline the invite. Try again.", () =>
                      dropInvite(i.id),
                    )
                  }
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {friends !== null && (
        <section className="friends-section">
          <div className="friends-head">
            <h2>Friends</h2>
            <div className="friends-filter" role="group" aria-label="Filter friends">
              <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                All
              </button>
              <button type="button" aria-pressed={filter === 'close'} onClick={() => setFilter('close')}>
                Close friends
              </button>
            </div>
          </div>
          <p className="muted">{EXPLAINER}</p>
          {shown.length === 0 ? (
            <p className="muted">
              {filter === 'close' ? 'Star friends to add them.' : 'No friends yet. Add someone by their handle.'}
            </p>
          ) : (
            <ul className="friends-list" aria-label="Friends">
              {shown.map((f) => (
                <li key={f.id} className="friends-row">
                  <Avatar handle={f.handle} url={f.avatarUrl} />
                  <span className="friends-main">
                    <Link href={`/user/${f.id}`} className="friends-handle">
                      {atHandle(f.handle)}
                    </Link>
                    {f.activeHangout && (
                      <span className="muted friends-sub">
                        at <Link href={`/e/${f.activeHangout.id}`}>{f.activeHangout.title}</Link>
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="friends-star"
                    aria-pressed={f.closeFriend}
                    aria-busy={starring.has(f.id) || undefined}
                    disabled={starring.has(f.id)}
                    aria-label={
                      f.closeFriend
                        ? `Remove ${atHandle(f.handle)} from close friends`
                        : `Add ${atHandle(f.handle)} to close friends`
                    }
                    onClick={() => void star(f)}
                  >
                    <span aria-hidden="true">{f.closeFriend ? 'Close friend' : 'Make close friend'}</span>
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => remove(f)}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="friends-toast" role="status" aria-live="polite">
        {toast}
      </div>
    </main>
  );
}

export function FriendsView() {
  return (
    <SignInRequired prompt="Sign in to see your friends">
      <FriendsPage />
    </SignInRequired>
  );
}
