'use client';

import './event-form.css';

import { type EventInput, EventInputSchema, type Vibe, VIBES, type Visibility } from '@hangout/shared';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { toLocalInput } from '@/lib/event-time';
import { DEFAULT_CENTER } from '@/lib/geo';
import { resizeToJpeg, uploadEventPhoto } from '@/lib/photo-upload';
import { vibeStyle } from '@/lib/vibe-style';

import type { PickedLocation } from './LocationPicker';

const LocationPicker = dynamic(() => import('./LocationPicker'), {
  ssr: false,
  loading: () => <div className="picker-map-wrap picker-loading" aria-hidden="true" />,
});

type Props = {
  /** An existing hangout to edit; without it the form starts empty with the app's defaults. */
  initial?: EventInput;
  onSubmit: (input: EventInput) => Promise<void>;
};

const HOUR_MS = 3_600_000;

// The app's wording (apps/mobile/src/components/EventForm.tsx).
const VISIBILITY: [Visibility, string][] = [
  ['public', 'Public'],
  ['friends', 'Friends only'],
  ['private', 'Close friends'],
];
const END_BEFORE_START = 'End time must be after the start.';

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `Lasts ${m} min`;
  if (m === 0) return `Lasts ${h}h`;
  return `Lasts ${h}h ${m}m`;
}

/** Like the app: starts in an hour, lasts two. */
function defaultTimes(now = Date.now()) {
  return { starts: toLocalInput(new Date(now + HOUR_MS)), ends: toLocalInput(new Date(now + 3 * HOUR_MS)) };
}

/** The hangout form for /create and /e/[id]/edit: the app's fields, wording and defaults. */
export function EventForm({ initial, onSubmit }: Props) {
  const ids = useId();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [vibe, setVibe] = useState<Vibe | null>(initial?.vibe ?? null);
  const [visibility, setVisibility] = useState<Visibility>(initial?.visibility ?? 'public');
  const [precision, setPrecision] = useState<'exact' | 'approx'>(initial?.precision ?? 'approx');
  const [location, setLocation] = useState<PickedLocation>(() => ({
    latitude: initial?.latitude ?? DEFAULT_CENTER.lat,
    longitude: initial?.longitude ?? DEFAULT_CENTER.lng,
    locationName: initial?.locationName ?? null,
  }));
  const [times, setTimes] = useState(() =>
    initial
      ? { starts: toLocalInput(new Date(initial.startsAt)), ends: toLocalInput(new Date(initial.endsAt)) }
      : defaultTimes(),
  );
  const [photoUrl, setPhotoUrl] = useState<string | null>(initial?.photoUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Loaded once, the first time Close friends is picked: whether the host has any to see the party.
  const [noCloseFriends, setNoCloseFriends] = useState(false);
  const askedFriends = useRef(false);
  useEffect(() => {
    if (visibility !== 'private' || askedFriends.current) return;
    askedFriends.current = true;
    api.friends().then(
      (r) => setNoCloseFriends(!r.friends.some((f) => f.closeFriend)),
      () => undefined, // the helper is a nicety; a failed load just hides it
    );
  }, [visibility]);
  const fileInput = useRef<HTMLInputElement>(null);

  const startMs = Date.parse(times.starts);
  const endMs = Date.parse(times.ends);
  const timesSet = !Number.isNaN(startMs) && !Number.isNaN(endMs);
  const endsAfterStarts = timesSet && endMs > startMs;
  const style = vibeStyle(vibe);

  // Moving the start keeps the length (at least an hour), like the app.
  function changeStart(value: string) {
    const next = Date.parse(value);
    if (Number.isNaN(next) || !timesSet) return setTimes((t) => ({ ...t, starts: value }));
    const length = Math.max(endMs - startMs, HOUR_MS);
    setTimes({ starts: value, ends: toLocalInput(new Date(next + length)) });
  }

  async function pickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // picking the same file again still fires a change
    if (!file) return;
    setPhotoError(null);
    if (!file.type.startsWith('image/')) {
      setPhotoError('Could not read that photo. Please try another.');
      return;
    }
    setUploading(true);
    try {
      let blob: Blob;
      try {
        blob = await resizeToJpeg(file);
      } catch {
        setPhotoError('Could not read that photo. Please try another.');
        return;
      }
      setPhotoUrl(await uploadEventPhoto(blob));
    } catch {
      setPhotoError("Couldn't upload that photo.");
    } finally {
      setUploading(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting || uploading) return;
    setError(null);
    const name = title.trim();
    setTitleError(name ? null : 'Give your hangout a title.');
    if (!name || !endsAfterStarts) return;

    const parsed = EventInputSchema.safeParse({
      title: name,
      description: description.trim(),
      vibe,
      latitude: location.latitude,
      longitude: location.longitude,
      locationName: location.locationName,
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
      photoUrl,
      precision,
      visibility,
    } satisfies EventInput);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form and try again.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(parsed.data);
      // Stay disabled after success: the page navigates away, and a second click before it does would post a
      // duplicate hangout.
    } catch (err) {
      setError(errorMessage(err, "Couldn't save your hangout. Try again."));
      setSubmitting(false);
    }
  }

  const busy = submitting || uploading;
  const label = initial ? 'Save changes' : 'Post hangout';

  return (
    <form className="event-form" onSubmit={submit} noValidate>
      <div className="form-photo" style={{ '--vibe': style.color } as React.CSSProperties}>
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a Storage URL of unknown size
          <img src={photoUrl} alt="Hangout photo" />
        ) : (
          <span className="form-photo-emoji" aria-hidden="true">
            {style.emoji}
          </span>
        )}
        {uploading && (
          <span className="form-photo-busy" role="status">
            Uploading…
          </span>
        )}
        <div className="form-photo-actions">
          <button type="button" className="form-photo-button" onClick={() => fileInput.current?.click()} disabled={uploading}>
            {photoUrl ? 'Change photo' : '📷 Add photo'}
          </button>
          {photoUrl && !uploading && (
            <button type="button" className="form-photo-button" onClick={() => setPhotoUrl(null)}>
              Remove
            </button>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          aria-label="Photo"
          onChange={(e) => void pickPhoto(e)}
        />
      </div>
      {photoError && (
        <p className="error form-hint" role="alert">
          {photoError}
        </p>
      )}

      <div className="form-field">
        <label htmlFor={`${ids}-title`} className="form-label">
          What’s happening?
        </label>
        <input
          id={`${ids}-title`}
          className="form-input form-input-title"
          placeholder="e.g. Sunset drinks at Cathedral Park"
          maxLength={80}
          value={title}
          aria-invalid={titleError ? true : undefined}
          aria-describedby={titleError ? `${ids}-title-error` : undefined}
          onChange={(e) => {
            setTitle(e.target.value);
            if (titleError && e.target.value.trim()) setTitleError(null);
          }}
        />
        {titleError && (
          <p id={`${ids}-title-error`} className="error form-hint">
            {titleError}
          </p>
        )}
      </div>

      <div className="form-field">
        <label htmlFor={`${ids}-details`} className="form-label">
          Details
        </label>
        <textarea
          id={`${ids}-details`}
          className="form-input form-textarea"
          placeholder="Add anything worth knowing — where exactly, what to bring…"
          maxLength={2000}
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="form-field">
        <span id={`${ids}-vibe`} className="form-label">
          Vibe
        </span>
        <div className="form-chips" role="group" aria-labelledby={`${ids}-vibe`}>
          {VIBES.map((v) => (
            <button
              key={v}
              type="button"
              className="form-chip"
              aria-pressed={vibe === v}
              style={{ '--vibe': vibeStyle(v).color } as React.CSSProperties}
              onClick={() => setVibe((cur) => (cur === v ? null : v))}
            >
              <span aria-hidden="true">{vibeStyle(v).emoji}</span> {v}
            </button>
          ))}
        </div>
      </div>

      <div className="form-section">
        <h2 className="form-heading">When</h2>
        <div className="form-times">
          <div>
            <label htmlFor={`${ids}-starts`} className="form-label">
              Starts
            </label>
            <input
              id={`${ids}-starts`}
              type="datetime-local"
              className="form-input"
              value={times.starts}
              onChange={(e) => changeStart(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${ids}-ends`} className="form-label">
              Ends
            </label>
            <input
              id={`${ids}-ends`}
              type="datetime-local"
              className="form-input"
              value={times.ends}
              min={times.starts || undefined}
              aria-invalid={timesSet && !endsAfterStarts ? true : undefined}
              onChange={(e) => setTimes((t) => ({ ...t, ends: e.target.value }))}
            />
          </div>
        </div>
        <p className={endsAfterStarts ? 'muted form-hint' : 'error form-hint'} aria-live="polite">
          {endsAfterStarts
            ? formatDuration(Math.round((endMs - startMs) / 60_000))
            : timesSet
              ? END_BEFORE_START
              : 'Pick when it starts and ends.'}
        </p>
      </div>

      <div className="form-section">
        <h2 className="form-heading">Where</h2>
        <LocationPicker value={location} onChange={setLocation} vibe={vibe} />
        <div className="form-switch-row">
          <div>
            <span id={`${ids}-exact`} className="form-switch-title">
              Show exact location
            </span>
            <p className="muted form-hint">Off shows only an approximate area until someone joins.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={precision === 'exact'}
            aria-labelledby={`${ids}-exact`}
            className="form-switch"
            onClick={() => setPrecision((p) => (p === 'exact' ? 'approx' : 'exact'))}
          >
            <span className="form-switch-knob" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="form-section">
        <h2 id={`${ids}-who`} className="form-heading">
          Who can see this
        </h2>
        <div className="form-chips" role="radiogroup" aria-labelledby={`${ids}-who`}>
          {VISIBILITY.map(([value, text]) => (
            <label key={value} className="form-chip form-radio" data-checked={visibility === value || undefined}>
              <input
                type="radio"
                name={`${ids}-visibility`}
                value={value}
                checked={visibility === value}
                onChange={() => setVisibility(value)}
              />
              {text}
            </label>
          ))}
        </div>
        {visibility === 'private' && (
          <>
            <p className="muted form-hint">Only your close friends and people you invite can see and join this.</p>
            {noCloseFriends && (
              <p className="muted form-hint">
                You haven&apos;t picked any close friends yet.{' '}
                {/* A new tab, so the unsaved form survives. */}
                <Link href="/friends" target="_blank" rel="noopener">
                  Pick close friends
                </Link>
              </p>
            )}
          </>
        )}
      </div>

      <div className="form-footer">
        {error && (
          <p className="error form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn form-submit" disabled={busy}>
          {submitting ? (initial ? 'Saving…' : 'Posting…') : label}
        </button>
      </div>
    </form>
  );
}
