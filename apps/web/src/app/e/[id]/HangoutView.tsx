'use client';

import './hangout.css';

import { ApiError, type EventDetail, type Person, type PublicEventDetail } from '@hangout/shared';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { useSession } from '@/components/SessionProvider';
import { useRequireAuth } from '@/components/useRequireAuth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { friendsLabel } from '@/lib/friends-label';
import { eventShareUrl } from '@/lib/share';

import { Chat } from './Chat';
import { EventWhen } from './EventWhen';
import { HostActions } from './HostActions';
import { InvitePicker } from './InvitePicker';
import { Hero, MapSection, PublicHangout, SourceLine, VibeLine } from './PublicHangout';

export type InitialPublic = PublicEventDetail | null | 'unavailable';

type Props = {
  id: string;
  /** The share-link token from `?k=`, kept through sign-in and join. */
  k: string | undefined;
  /** The server render's result: the event, null (private or gone), or 'unavailable' (API slow or down). */
  initial: InitialPublic;
};

type Loaded<T> = { key: string; value: T | 'gone' | 'error' };
/** The signed-in load: the event, 404 ('gone'), or why it failed (an API refusal verbatim, else null). */
type DetailState = { key: string } & ({ event: EventDetail } | { gone: true } | { error: string | null });

const GONE = 'This hangout is private or no longer exists';
const isNotFound = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 400);
const LOAD_FAILED = "Couldn't load this hangout. Try again.";

function Gone() {
  return (
    <div className="hangout-state">
      <span className="hangout-state-emoji" aria-hidden="true">
        🔒
      </span>
      <p className="hangout-state-title">{GONE}</p>
    </div>
  );
}

function LoadError({ message = LOAD_FAILED, onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <div className="hangout-state">
      <p className="hangout-state-title">{message}</p>
      <button type="button" className="btn btn-small" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="hangout hangout-skeleton" role="status" aria-label="Loading hangout">
      <div className="hangout-hero" />
      <div className="hangout-layout">
        <div className="hangout-main">
          <div className="hangout-skeleton-line" />
          <div className="hangout-skeleton-line hangout-skeleton-short" />
        </div>
      </div>
    </div>
  );
}

const personName = (p: Person) => (p.handle ? `@${p.handle}` : 'A member');

function Avatar({ person, size = 40 }: { person: Person; size?: number }) {
  return (
    <span className="hangout-avatar" style={{ width: size, height: size }} aria-hidden="true">
      {person.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
        <img src={person.avatarUrl} alt="" width={size} height={size} />
      ) : (
        (person.handle ?? '?').slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

/** "Link copied" and friends: a polite live region that clears itself. */
function useToast(): [string | null, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (next: string) => {
    clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(null), 2500);
  };
  return [message, show];
}

type SignedInProps = {
  event: EventDetail;
  /** Shared with the public view, so a join started there keeps its pending state and error here. */
  joining: boolean;
  joinError: string | null;
  onJoin: () => void;
  onChanged: () => void;
  onLinkChange: (token: string | null) => void;
  /** A signed-in, verified (non-anonymous) viewer; only they can invite. */
  signedIn: boolean;
};

function SignedInHangout({ event, joining, joinError, onJoin, onChanged, onLinkChange, signedIn }: SignedInProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const [inviting, setInviting] = useState(false);

  async function act(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (e) {
      setError(errorMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const url = eventShareUrl(location.origin, event.id, event.linkToken ?? undefined);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: event.title, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return; // the visitor closed the sheet
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link copied');
    } catch {
      showToast("Couldn't copy the link");
    }
  }

  const friendsText = friendsLabel(event.friendsGoing, event.startsAt, event.endsAt);
  const friends = friendsText ? ` · ${friendsText}` : '';
  // Only the host may invite to a private hangout; on the others anyone who can see it may.
  const canInvite = signedIn && (event.visibility !== 'private' || event.isHost);

  return (
    <article className="hangout">
      <Hero event={event} />
      <div className="hangout-layout">
        <div className="hangout-main">
          <h1 className="hangout-title">{event.title}</h1>
          <VibeLine event={event} />
          {event.business?.verified && <p className="hangout-business">✔ Hosted by {event.business.name}</p>}
          <SourceLine source={event.source} />
          {event.visibility !== 'public' && (
            <p className="hangout-private">🔒 {event.visibility === 'friends' ? 'Friends only' : 'Close friends'}</p>
          )}

          <div className="hangout-host" role="group" aria-label="Host">
            <Avatar person={event.host} size={48} />
            <div>
              <p className="hangout-host-label">Hosted by</p>
              <p className="hangout-host-name">
                <Link href={`/user/${event.host.id}`}>{personName(event.host)}</Link>
              </p>
            </div>
          </div>

          {event.isHost && <HostActions event={event} onLinkChange={onLinkChange} />}

          {event.description && (
            <section className="hangout-section" aria-label="About">
              <h2>About</h2>
              <p className="hangout-description">{event.description}</p>
            </section>
          )}

          <MapSection
            latitude={event.latitude}
            longitude={event.longitude}
            approximate={event.approximate}
            vibe={event.vibe}
          >
            {event.locationName && <p className="hangout-place">📍 {event.locationName}</p>}
          </MapSection>

          <section className="hangout-section" aria-label="Who's going">
            <h2>Who&apos;s going</h2>
            <p className="muted">
              {event.goingCount} going{friends}
            </p>
            <ul className="hangout-people">
              {event.attendees.map((p) => (
                <li key={p.id}>
                  <Avatar person={p} />
                  <Link href={`/user/${p.id}`}>{personName(p)}</Link>
                  {p.id === event.host.id && <small className="muted">Host</small>}
                </li>
              ))}
            </ul>
          </section>

          {/* Signed-in visitors only; people who are going can post. */}
          <section className="hangout-section" data-slot="chat" aria-label="Chat">
            <Chat key={event.id} eventId={event.id} isGoing={event.isGoing} />
          </section>
        </div>

        <aside className="hangout-card">
          <p className="hangout-card-when">
            <EventWhen startsAt={event.startsAt} endsAt={event.endsAt} range />
          </p>
          <p className="hangout-card-going">
            {event.goingCount} going{friends}
          </p>
          {!event.isHost &&
            (event.isGoing ? (
              <button
                type="button"
                className="btn-ghost hangout-cta"
                disabled={busy}
                onClick={() => act(() => api.leave(event.id), "Couldn't leave this hangout. Try again.")}
              >
                {busy ? 'Leaving…' : 'Leave'}
              </button>
            ) : (
              <button
                type="button"
                className="btn hangout-cta"
                disabled={joining || busy}
                onClick={() => {
                  setError(null);
                  onJoin();
                }}
              >
                {joining ? 'Joining…' : "I'm in!"}
              </button>
            ))}
          {event.isHost && <p className="hangout-note">You&apos;re hosting this one.</p>}
          <button type="button" className="btn-ghost hangout-cta" onClick={share}>
            Share
          </button>
          {canInvite && (
            <button type="button" className="btn-ghost hangout-cta" onClick={() => setInviting(true)}>
              Invite friends
            </button>
          )}
          {(error ?? joinError) && (
            <p className="error hangout-error" role="alert">
              {error ?? joinError}
            </p>
          )}
        </aside>
      </div>
      <div className="hangout-toast" role="status" aria-live="polite">
        {toast}
      </div>
      {inviting && <InvitePicker eventId={event.id} onClose={() => setInviting(false)} />}
    </article>
  );
}

/**
 * /e/[id] in the browser. Starts from the server render (public view, private-or-gone, or a skeleton when the
 * API was too slow) and, once the visitor is signed in, replaces it with the full view from GET /v1/events/:id.
 */
export function HangoutView({ id, k, initial }: Props) {
  const { session } = useSession();
  const signedIn = !!session && !session.user.is_anonymous;
  const userId = session?.user.id ?? null;
  const requireAuth = useRequireAuth();

  // Public view: the server's result, or a browser load when the server gave up ('unavailable').
  const [publicAttempt, setPublicAttempt] = useState(0);
  const [pub, setPub] = useState<Loaded<PublicEventDetail | null> | null>(
    initial === 'unavailable' ? null : { key: 'server', value: initial },
  );
  const publicKey = `${id}|${k ?? ''}|${publicAttempt}`;
  const needPublic = initial === 'unavailable' && !signedIn && pub?.key !== publicKey;

  useEffect(() => {
    if (!needPublic) return;
    let live = true;
    api.getPublicEvent(id, k).then(
      (event) => live && setPub({ key: publicKey, value: event }),
      (e) => live && setPub({ key: publicKey, value: isNotFound(e) ? null : 'error' }),
    );
    return () => {
      live = false;
    };
  }, [needPublic, publicKey, id, k]);

  // Signed-in view. `joined` covers the moment between a join from the public view and the session update.
  const [joined, setJoined] = useState(false);
  const [reload, setReload] = useState(0);
  const [detail, setDetail] = useState<DetailState | null>(null);
  const wantDetail = signedIn || joined;
  // Keyed by account too, so a new account always loads its own view.
  const detailKey = wantDetail ? `${userId ?? ''}|${id}|${k ?? ''}|${reload}` : null;

  useEffect(() => {
    if (!detailKey) return;
    let live = true;
    api.getEvent(id, k).then(
      (event) => live && setDetail({ key: detailKey, event }),
      (e) => {
        if (!live) return;
        // Only 404 means private or gone; other refusals are the API's own words.
        if (e instanceof ApiError && e.status === 404) setDetail({ key: detailKey, gone: true });
        else setDetail({ key: detailKey, error: e instanceof ApiError && e.status < 500 ? e.message : null });
      },
    );
    return () => {
      live = false;
    };
  }, [detailKey, id, k]);

  // One join for both views: a join queued from the public view usually runs after the signed-in view has
  // replaced it (the sign-in lands first), so its pending state and error live here, shared by both.
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const joiningRef = useRef(false);

  // Signing out (or into another account) drops everything the last account saw: host, attendees, chat and the
  // exact place must not stay on screen. Reset during render, so the old view never paints for the new account.
  const [viewer, setViewer] = useState(userId);
  if (viewer !== userId) {
    setViewer(userId);
    setJoined(false);
    setDetail(null);
    setJoinError(null);
  }

  const join = async () => {
    if (joiningRef.current) return; // one join at a time, whichever button started it
    joiningRef.current = true;
    setJoining(true);
    setJoinError(null);
    try {
      await api.join(id, k);
      setJoined(true);
      setReload((r) => r + 1);
    } catch (e) {
      setJoinError(errorMessage(e, "Couldn't join this hangout. Try again."));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  };
  const joinFromPublic = () => requireAuth(join);

  if (wantDetail && detail) {
    const current = detail.key === detailKey;
    if ('event' in detail) {
      // Shown while a reload (after join/leave) is in flight too, so the page doesn't flash.
      return (
        <SignedInHangout
          event={detail.event}
          joining={joining}
          joinError={joinError}
          signedIn={signedIn}
          onJoin={() => void join()}
          onChanged={() => setReload((r) => r + 1)}
          onLinkChange={(token) =>
            setDetail((d) => (d && 'event' in d ? { ...d, event: { ...d.event, linkToken: token } } : d))
          }
        />
      );
    }
    if (current && 'gone' in detail) return <Gone />;
    if (current && 'error' in detail) {
      return <LoadError message={detail.error ?? undefined} onRetry={() => setReload((r) => r + 1)} />;
    }
  }
  if (wantDetail && !pub) return <Skeleton />;

  if (!pub || needPublic) return <Skeleton />;
  if (pub.value === 'error') return <LoadError onRetry={() => setPublicAttempt((a) => a + 1)} />;
  if (pub.value === 'gone' || pub.value === null) return wantDetail ? <Skeleton /> : <Gone />;
  return (
    <PublicHangout
      event={pub.value}
      onJoin={joinFromPublic}
      joining={joining}
      loadingSignedIn={wantDetail}
      error={joinError}
    />
  );
}
