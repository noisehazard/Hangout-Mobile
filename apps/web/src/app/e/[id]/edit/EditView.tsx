'use client';

import { ApiError, type EventDetail, type EventInput, type Vibe, VIBES } from '@hangout/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { EventForm } from '@/components/EventForm';
import { FormSkeleton, SignInRequired } from '@/components/SignInRequired';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

type Loaded = { key: number } & ({ event: EventDetail } | { gone: true } | { error: string });

const NOT_YOURS = 'You can only edit your own hangouts.';
const GONE = 'This hangout is private or no longer exists';
const LOAD_FAILED = "Couldn't load this hangout. Try again.";

const isVibe = (v: string | null): v is Vibe => v !== null && (VIBES as readonly string[]).includes(v);

/** The form's starting values from the host's own view of the hangout (the host always gets the exact point). */
export function toEventInput(e: EventDetail): EventInput {
  return {
    title: e.title,
    description: e.description,
    vibe: isVibe(e.vibe) ? e.vibe : null,
    latitude: e.latitude,
    longitude: e.longitude,
    locationName: e.locationName,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    photoUrl: e.photoUrl,
    precision: e.precision,
    visibility: e.visibility,
  };
}

function State({ emoji, title, children }: { emoji: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="event-state">
      <span className="event-state-emoji" aria-hidden="true">
        {emoji}
      </span>
      <p className="event-state-title">{title}</p>
      {children}
    </div>
  );
}

function EditLoaded({ id }: { id: string }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let live = true;
    api.getEvent(id).then(
      (event) => live && setLoaded({ key: attempt, event }),
      (e) => {
        if (!live) return;
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setLoaded({ key: attempt, gone: true });
        else setLoaded({ key: attempt, error: errorMessage(e, LOAD_FAILED) });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  if (!loaded || loaded.key !== attempt) return <FormSkeleton label="Loading hangout" />;
  if ('gone' in loaded) return <State emoji="🔒" title={GONE} />;
  if ('error' in loaded) {
    return (
      <State emoji="⚠️" title={loaded.error}>
        <button type="button" className="btn" onClick={() => setAttempt((a) => a + 1)}>
          Retry
        </button>
      </State>
    );
  }
  if (!loaded.event.isHost) {
    return (
      <State emoji="✋" title={NOT_YOURS}>
        <Link href={`/e/${id}`} className="btn">
          Back to the hangout
        </Link>
      </State>
    );
  }

  const save = async (input: EventInput) => {
    await api.updateEvent(id, input);
    router.push(`/e/${id}`);
  };
  return (
    <main className="event-page">
      <h1 className="event-page-title">Edit hangout</h1>
      <p className="event-page-sub">
        <Link href={`/e/${id}`}>← Back to the hangout</Link>
      </p>
      <EventForm initial={toEventInput(loaded.event)} onSubmit={save} />
    </main>
  );
}

/** /e/[id]/edit: the host's form, prefilled from GET /v1/events/:id. */
export function EditView({ id }: { id: string }) {
  return (
    <SignInRequired prompt="Sign in to edit your hangout">
      <EditLoaded id={id} />
    </SignInRequired>
  );
}
