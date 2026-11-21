'use client';

import type { EventDetail } from '@hangout/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';

import { api } from '@/lib/api';

import { errorMessage } from './errors';

type Props = {
  event: Pick<EventDetail, 'id' | 'startsAt' | 'linkToken'>;
  onLinkChange: (token: string | null) => void;
};

const WEEK_MS = 7 * 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** A datetime-local value ("2031-02-03T19:30") in the browser's zone. */
function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The repeat picker starts on the same weekday and time, the first such slot still ahead (like the app's "Next week"). */
function defaultRepeat(startsAt: string, now = Date.now()): string {
  let t = Date.parse(startsAt) + WEEK_MS;
  while (t <= now) t += WEEK_MS;
  return toLocalInput(new Date(t));
}

/** Host-only tools: edit, delete (behind a confirm), repeat at a new time, and the share link on or off. */
export function HostActions({ event, onLinkChange }: Props) {
  const router = useRouter();
  const ids = useId();
  const [confirming, setConfirming] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const [repeatAt, setRepeatAt] = useState(() => defaultRepeat(event.startsAt));
  const [busy, setBusy] = useState<'delete' | 'repeat' | 'link' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const linkOn = event.linkToken !== null;

  async function run(kind: NonNullable<typeof busy>, fallback: string, work: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e, fallback));
    } finally {
      setBusy(null);
    }
  }

  const remove = () =>
    run('delete', "Couldn't delete this hangout. Try again.", async () => {
      await api.deleteEvent(event.id);
      router.push('/');
    });

  const repeat = (e: FormEvent) => {
    e.preventDefault();
    const at = new Date(repeatAt);
    if (Number.isNaN(at.getTime())) return;
    void run('repeat', "Couldn't repeat this hangout. Try again.", async () => {
      const copy = await api.duplicateEvent(event.id, at.toISOString());
      router.push(`/e/${copy.id}`);
    });
  };

  const toggleLink = () =>
    run('link', linkOn ? "Couldn't stop link sharing. Try again." : "Couldn't turn on link sharing. Try again.", async () => {
      if (linkOn) {
        await api.disableLink(event.id);
        onLinkChange(null);
      } else {
        onLinkChange((await api.enableLink(event.id)).token);
      }
    });

  return (
    <section className="hangout-section host-tools" aria-label="Host tools">
      <h2>Your hangout</h2>
      <div className="host-buttons">
        <Link href={`/e/${event.id}/edit`} className="btn-ghost">
          Edit
        </Link>
        <button
          type="button"
          className="btn-ghost"
          aria-expanded={repeating}
          onClick={() => setRepeating((v) => !v)}
        >
          Repeat
        </button>
        <button type="button" className="btn-ghost host-danger" onClick={() => setConfirming(true)}>
          Delete
        </button>
      </div>

      {repeating && (
        <form className="host-panel" onSubmit={repeat}>
          <label htmlFor={`${ids}-repeat`} className="host-label">
            New start
          </label>
          <p className="muted host-hint">Same place, same details, new time.</p>
          <div className="host-row">
            <input
              id={`${ids}-repeat`}
              type="datetime-local"
              className="field host-input"
              value={repeatAt}
              onChange={(e) => setRepeatAt(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-small" disabled={!repeatAt || busy === 'repeat'}>
              {busy === 'repeat' ? 'Posting…' : 'Post again'}
            </button>
          </div>
        </form>
      )}

      {confirming && (
        <div className="host-panel" role="alertdialog" aria-labelledby={`${ids}-del`} aria-describedby={`${ids}-del-text`}>
          <p id={`${ids}-del`} className="host-label">
            Delete this hangout?
          </p>
          <p id={`${ids}-del-text`} className="muted host-hint">
            This can&apos;t be undone.
          </p>
          <div className="host-row">
            <button type="button" className="btn-ghost" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-small" onClick={remove} disabled={busy === 'delete'}>
              {busy === 'delete' ? 'Deleting…' : 'Delete hangout'}
            </button>
          </div>
        </div>
      )}

      <div className="host-link">
        <div>
          <span id={`${ids}-link`} className="host-label">
            Share link
          </span>
          <p className="muted host-hint">
            {linkOn
              ? "On: anyone with your Share link can see this hangout and join, even if they aren't your friend."
              : 'Off: your Share link only opens for people who can already see this hangout.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={linkOn}
          aria-labelledby={`${ids}-link`}
          className="host-switch"
          onClick={toggleLink}
          disabled={busy === 'link'}
        >
          <span className="host-switch-knob" aria-hidden="true" />
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
