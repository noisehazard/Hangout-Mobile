'use client';

import './profile.css';

import { ApiError, atHandle, type PublicProfile, REPORT_REASONS, type ReportReason } from '@hangout/shared';
import Link from 'next/link';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

import { SignInRequired } from '@/components/SignInRequired';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { whenRange } from '@/lib/event-time';

const NOT_AVAILABLE = "This profile isn't available.";
const REPORT_THANKS = 'Thanks — our team will take a look.';

type Load = { id: string } & ({ profile: PublicProfile } | { error: string; notFound: boolean });

function memberSince(iso: string): string {
  return `Member since ${new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`;
}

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

/** Pick a reason. Modal like InvitePicker: focus moves in, Tab stays inside, Escape closes, focus returns. */
function ReportDialog({
  onPick,
  onClose,
  error,
  busy,
  returnFocus,
}: {
  returnFocus: RefObject<HTMLElement | null>;
  onPick: (reason: ReportReason) => void;
  onClose: () => void;
  error: string | null;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const trigger = returnFocus.current;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onCloseRef.current();
      if (e.key !== 'Tab' || !dialog.current) return;
      const items = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!first || !last || !dialog.current.contains(active)) {
        e.preventDefault();
        (first ?? dialog.current).focus();
      } else if (e.shiftKey && (active === first || active === dialog.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      trigger?.focus();
    };
  }, [returnFocus]);

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="report-title" tabIndex={-1} ref={dialog}>
        <button type="button" className="dialog-close" aria-label="Cancel" onClick={onClose}>
          ×
        </button>
        <h2 id="report-title">Report user</h2>
        <div className="profile-reasons">
          {REPORT_REASONS.map((reason) => (
            <button key={reason} type="button" className="btn-ghost" disabled={busy} onClick={() => onPick(reason)}>
              {reason}
            </button>
          ))}
        </div>
        {error && (
          <p className="profile-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function Profile({ profile, onChanged }: { profile: PublicProfile; onChanged: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuList = useRef<HTMLDivElement>(null);

  // A real menu: focus the first item on open, close on an outside click.
  useEffect(() => {
    if (!menu) return;
    menuList.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuList.current?.contains(t) && !menuButton.current?.contains(t)) setMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setMenu(false);
      menuButton.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(menuList.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  const { relationship: rel } = profile;
  const name = atHandle(profile.handle);

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(errorMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  };

  const removeFriend = () => {
    if (!window.confirm(`Remove ${name} from your friends?`)) return;
    void run(() => api.removeFriend(profile.id), "Couldn't remove this friend. Try again.");
  };

  const blockUser = () => {
    setMenu(false);
    if (!window.confirm(`Block ${name}? You won't see each other anymore.`)) return;
    void run(() => api.block(profile.id), "Couldn't block this user. Try again.");
  };

  const reportInFlight = useRef(false);
  const report = async (reason: ReportReason) => {
    if (reportInFlight.current) return;
    reportInFlight.current = true;
    setBusy(true);
    setReportError(null);
    try {
      await api.report({ targetType: 'user', targetId: profile.id, reason });
      setReporting(false);
      showToast(REPORT_THANKS);
    } catch (e) {
      setReportError(errorMessage(e, "Couldn't send your report. Try again."));
    } finally {
      reportInFlight.current = false;
      setBusy(false);
    }
  };

  const blocked = rel === 'i_blocked';
  const handle = profile.handle;

  return (
    <main className="event-page profile">
      <div className="profile-head">
        {!blocked && (
          <span className="profile-avatar" aria-hidden="true">
            {profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
              <img src={profile.avatarUrl} alt="" width={96} height={96} />
            ) : (
              (handle ?? '?').slice(0, 1).toUpperCase()
            )}
          </span>
        )}
        <div>
          <h1 className="profile-name">
            {name}
            {!blocked && profile.verified && (
              <span className="profile-verified" role="img" aria-label="Verified">
                Verified
              </span>
            )}
          </h1>
          {!blocked && profile.memberSince && <p className="muted profile-facts">{memberSince(profile.memberSince)}</p>}
          {!blocked && profile.mutualFriends > 0 && (
            <p className="muted profile-facts">
              {profile.mutualFriends} mutual {profile.mutualFriends === 1 ? 'friend' : 'friends'}
            </p>
          )}
        </div>
      </div>

      <div className="profile-actions">
        {rel === 'self' && (
          <Link href="/you" className="btn">
            Edit your profile
          </Link>
        )}
        {rel === 'none' && handle && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(() => api.sendFriendRequest(handle), "Couldn't send the request. Try again.")}
          >
            Add friend
          </button>
        )}
        {rel === 'outgoing' && (
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={() => void run(() => api.removeFriend(profile.id), "Couldn't withdraw the request. Try again.")}
          >
            Requested
          </button>
        )}
        {rel === 'incoming' && profile.requestId && (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(() => api.acceptFriendRequest(profile.requestId!), "Couldn't accept the request. Try again.")
              }
            >
              Accept
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={busy}
              onClick={() =>
                void run(() => api.declineFriendRequest(profile.requestId!), "Couldn't decline the request. Try again.")
              }
            >
              Decline
            </button>
          </>
        )}
        {rel === 'friends' && (
          <>
            <span className="profile-friends">Friends</span>
            <button type="button" className="btn-ghost" disabled={busy} onClick={removeFriend}>
              Remove friend
            </button>
          </>
        )}
        {blocked && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(() => api.unblock(profile.id), "Couldn't unblock this user. Try again.")}
          >
            Unblock
          </button>
        )}

        {rel !== 'self' && !blocked && (
          <div className="profile-menu">
            <button
              type="button"
              ref={menuButton}
              className="profile-menu-button"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu((m) => !m)}
            >
              <span aria-hidden="true">⋯</span>
            </button>
            {menu && (
              <div className="profile-menu-list" role="menu" aria-label="Profile actions" ref={menuList} onKeyDown={onMenuKey}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    setReportError(null);
                    setReporting(true);
                  }}
                >
                  Report user
                </button>
                <button type="button" role="menuitem" onClick={blockUser}>
                  Block user
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="profile-error" role="alert">
          {error}
        </p>
      )}

      {!blocked && (
        <>
          <section className="profile-section" aria-labelledby="profile-about">
            <h2 id="profile-about" className="profile-section-title">
              About
            </h2>
            {profile.bio ? (
              <p className="profile-bio">{profile.bio}</p>
            ) : rel === 'self' ? (
              <p className="muted">
                Add a bio on your <Link href="/you">You page</Link> so people know who they&apos;re meeting.
              </p>
            ) : (
              <p className="muted">{name} hasn&apos;t written a bio yet.</p>
            )}
          </section>

          <section className="profile-section" aria-labelledby="profile-hosting">
            <h2 id="profile-hosting" className="profile-section-title">
              Hosting
            </h2>
            {profile.hangouts.length === 0 ? (
              <p className="muted">No upcoming hangouts.</p>
            ) : (
              <ul className="profile-hangouts">
                {profile.hangouts.map((h) => (
                  <li key={h.id}>
                    <Link href={`/e/${h.id}`} className="profile-hangout">
                      <span className="profile-hangout-title">{h.title}</span>
                      <span className="muted profile-hangout-meta">
                        {whenRange(h.startsAt, h.endsAt)} · {h.goingCount} going
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <div className="profile-toast" role="status" aria-live="polite">
        {toast}
      </div>
      {reporting && (
        <ReportDialog onPick={(r) => void report(r)} onClose={() => setReporting(false)}
          error={reportError}
          busy={busy}
          returnFocus={menuButton}
        />
      )}
    </main>
  );
}

function ProfilePage({ id }: { id: string }) {
  const [load, setLoad] = useState<Load | null>(null);

  const fetchProfile = useCallback(async (): Promise<Load> => {
    try {
      return { id, profile: await api.getProfile(id) };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { id, error: NOT_AVAILABLE, notFound: true };
      return { id, error: errorMessage(e, "Couldn't load this profile. Try again."), notFound: false };
    }
  }, [id]);

  useEffect(() => {
    let live = true;
    void fetchProfile().then((next) => live && setLoad(next));
    return () => {
      live = false;
    };
  }, [fetchProfile]);

  const refresh = useCallback(async () => setLoad(await fetchProfile()), [fetchProfile]);

  if (!load || load.id !== id) {
    return (
      <main className="event-page profile">
        <p className="muted" role="status">
          Loading
        </p>
      </main>
    );
  }
  if ('error' in load) {
    return (
      <main className="event-page profile">
        <p className={load.notFound ? 'profile-name' : 'profile-error'} role={load.notFound ? undefined : 'alert'}>
          {load.error}
        </p>
        {!load.notFound && (
          <button type="button" className="btn btn-small" onClick={() => void refresh()}>
            Retry
          </button>
        )}
      </main>
    );
  }
  return <Profile profile={load.profile} onChanged={refresh} />;
}

export function ProfileView({ id }: { id: string }) {
  return (
    <SignInRequired prompt="Sign in to see this profile">
      <ProfilePage id={id} />
    </SignInRequired>
  );
}
