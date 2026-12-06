'use client';

import './you.css';

import { atHandle, BIO_MAX, type BlockedUser, type EventList, SUPPORT_EMAIL } from '@hangout/shared';
import Link from 'next/link';
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';

import { useSession } from '@/components/SessionProvider';
import { SignInRequired } from '@/components/SignInRequired';
import { api } from '@/lib/api';
import { removeAvatar, uploadAvatar } from '@/lib/avatar-upload';
import { errorMessage } from '@/lib/errors';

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

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

function YouPage() {
  const { session, me, signOut, setMe } = useSession();
  const userId = session?.user.id ?? me?.id ?? '';
  const [handle, setHandle] = useState(me?.handle ?? '');
  const [handleError, setHandleError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [bio, setBio] = useState(me?.bio ?? '');
  const [bioError, setBioError] = useState<string | null>(null);
  const [savingBio, setSavingBio] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [events, setEvents] = useState<EventList['events'] | null>(null);
  const [blocked, setBlocked] = useState<BlockedUser[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const fileInput = useRef<HTMLInputElement>(null);

  // Only apply a profile update if this page is still mounted for the same signed-in user.
  const current = useRef(userId);
  useEffect(() => {
    current.current = userId;
    return () => {
      current.current = '';
    };
  }, [userId]);

  // Fill the field once the profile arrives, without overwriting what the user has typed since.
  const filled = useRef(!!me);
  useEffect(() => {
    if (me && !filled.current) {
      filled.current = true;
      setHandle(me.handle ?? '');
      setBio(me.bio ?? '');
    }
  }, [me]);

  useEffect(() => {
    let live = true;
    Promise.all([api.myEvents(), api.blocked()]).then(
      ([e, b]) => {
        if (!live) return;
        setEvents(e.events);
        setBlocked(b.blocked);
      },
      (err) => live && setListError(errorMessage(err, "Couldn't load your hangouts. Try again.")),
    );
    return () => {
      live = false;
    };
  }, []);

  const cleanBio = bio.trim();
  const saveBio = async (e: FormEvent) => {
    e.preventDefault();
    if (savingBio) return;
    setSavingBio(true);
    setBioError(null);
    try {
      const updated = await api.updateMe({ bio: cleanBio || null });
      if (current.current === userId) setMe(updated);
      setBio(updated.bio ?? '');
      showToast('Saved');
    } catch (err) {
      setBioError(errorMessage(err, "Couldn't save your bio. Try again."));
    } finally {
      setSavingBio(false);
    }
  };

  const cleanHandle = handle.trim().replace(/^@+/, '').trim();
  const saveHandle = async (e: FormEvent) => {
    e.preventDefault();
    const clean = cleanHandle;
    if (!clean || saving) return;
    setSaving(true);
    setHandleError(null);
    try {
      const updated = await api.updateMe({ handle: clean });
      if (current.current === userId) setMe(updated);
      setHandle(clean);
      showToast('Saved');
    } catch (err) {
      setHandleError(errorMessage(err, "Couldn't save your handle. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !userId || photoBusy) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const url = await uploadAvatar(file, userId);
      const updated = await api.updateMe({ avatarUrl: url });
      if (current.current === userId) setMe(updated);
      showToast('Photo updated');
    } catch (err) {
      setPhotoError(errorMessage(err, "Couldn't upload that photo. Try another image."));
    } finally {
      setPhotoBusy(false);
    }
  };

  const clearPhoto = async () => {
    if (!userId || photoBusy) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const updated = await api.updateMe({ avatarUrl: null });
      if (current.current === userId) setMe(updated);
      await removeAvatar(userId).catch(() => {}); // the profile no longer points at it; a leftover file is harmless
      showToast('Photo removed');
    } catch (err) {
      setPhotoError(errorMessage(err, "Couldn't remove your photo. Try again."));
    } finally {
      setPhotoBusy(false);
    }
  };

  const unblock = async (u: BlockedUser) => {
    setListError(null);
    try {
      await api.unblock(u.id);
      setBlocked((list) => list?.filter((x) => x.id !== u.id) ?? null);
    } catch (err) {
      setListError(errorMessage(err, "Couldn't unblock. Try again."));
    }
  };

  const supportBody = `\n\n---\nHandle: @${me?.handle ?? 'unknown'}`;
  const supportHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Hangout feedback')}&body=${encodeURIComponent(supportBody)}`;

  const initial = (me?.handle ?? '?').slice(0, 1).toUpperCase();

  return (
    <main className="event-page you">
      <h1>You</h1>

      <section className="you-section" aria-label="Profile photo">
        <div className="you-photo">
          <span className="you-avatar" aria-hidden="true">
            {me?.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
              <img src={me.avatarUrl} alt="" width={80} height={80} />
            ) : (
              initial
            )}
          </span>
          <div className="you-photo-actions">
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              aria-label="Upload a photo"
              onChange={(e) => void pick(e)}
            />
            <button
              type="button"
              className="btn btn-small"
              disabled={photoBusy}
              onClick={() => fileInput.current?.click()}
            >
              {me?.avatarUrl ? 'Change photo' : 'Add photo'}
            </button>
            {me?.avatarUrl && (
              <button type="button" className="btn-ghost" disabled={photoBusy} onClick={() => void clearPhoto()}>
                Remove photo
              </button>
            )}
          </div>
        </div>
        {photoError && (
          <p className="you-error" role="alert">
            {photoError}
          </p>
        )}
      </section>

      <section className="you-section">
        <form className="you-handle" onSubmit={(e) => void saveHandle(e)}>
          <label className="field-label" htmlFor="you-handle">
            Handle
          </label>
          <input
            id="you-handle"
            className="field"
            value={handle}
            maxLength={20}
            autoCapitalize="none"
            autoCorrect="off"
            onChange={(e) => setHandle(e.target.value)}
          />
          <button type="submit" className="btn btn-small" disabled={saving || !cleanHandle || cleanHandle === me?.handle}>
            Save
          </button>
        </form>
        {handleError && (
          <p className="you-error" role="alert">
            {handleError}
          </p>
        )}

        <form className="you-bio" onSubmit={(e) => void saveBio(e)}>
          <label className="field-label" htmlFor="you-bio">
            Bio
          </label>
          <textarea
            id="you-bio"
            className="field"
            rows={3}
            maxLength={BIO_MAX}
            placeholder="A line or two about you: what you like to do, what you're up for."
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
          <div className="you-bio-row">
            <span className="muted you-bio-count" aria-live="polite">
              {bio.length}/{BIO_MAX}
            </span>
            <button type="submit" className="btn btn-small" disabled={savingBio || cleanBio === (me?.bio ?? '')}>
              Save bio
            </button>
          </div>
        </form>
        {bioError && (
          <p className="you-error" role="alert">
            {bioError}
          </p>
        )}
      </section>

      {listError && (
        <p className="you-error" role="alert">
          {listError}
        </p>
      )}

      <section className="you-section">
        <h2>Your hangouts</h2>
        {events === null ? null : events.length === 0 ? (
          <p className="muted">You haven&apos;t posted or joined any hangouts yet.</p>
        ) : (
          <ul className="you-list" aria-label="Your hangouts">
            {events.map((ev) => (
              <li key={ev.id} className="you-row">
                <Link href={`/e/${ev.id}`}>{ev.title}</Link>
                <span className="muted">{when(ev.startsAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="you-section">
        <h2>Blocked users</h2>
        {blocked === null ? null : blocked.length === 0 ? (
          <p className="muted">You haven&apos;t blocked anyone.</p>
        ) : (
          <ul className="you-list" aria-label="Blocked users">
            {blocked.map((u) => (
              <li key={u.id} className="you-row">
                <span>{atHandle(u.handle)}</span>
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={`Unblock ${atHandle(u.handle)}`}
                  onClick={() => void unblock(u)}
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="you-section">
        <h2>Notifications</h2>
        <p className="muted">Push notifications are on the phone app for now.</p>
      </section>

      <section className="you-section you-links">
        {me?.isAdmin && <Link href="/admin">Admin</Link>}
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <a href={supportHref}>Help &amp; feedback</a>
        <Link href="/delete-account">Delete account</Link>
        <div>
          <button type="button" className="btn-ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </section>

      <div className="you-toast" role="status" aria-live="polite">
        {toast}
      </div>
    </main>
  );
}

export function YouView() {
  return (
    <SignInRequired prompt="Sign in to see your profile">
      <YouPage />
    </SignInRequired>
  );
}
