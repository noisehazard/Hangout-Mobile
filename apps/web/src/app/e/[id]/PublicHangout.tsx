'use client';

import type { EventSource, PublicEventDetail } from '@hangout/shared';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

import { flyerParts, isLive } from '@/lib/event-time';
import { VibeStamp } from '@/components/VibeStamp';
import { vibeStyle } from '@/lib/vibe-style';

import { EventWhen, useHydrated } from './EventWhen';

const HangoutMap = dynamic(() => import('./HangoutMap'), {
  ssr: false,
  loading: () => <div className="hangout-map hangout-map-loading" aria-hidden="true" />,
});

type HeroEvent = Pick<PublicEventDetail, 'photoUrl' | 'vibe' | 'startsAt' | 'endsAt' | 'business'>;

/** The big photo, or the typeset flyer on the vibe's tint when there is none. */
export function Hero({ event }: { event: HeroEvent }) {
  const style = vibeStyle(event.vibe);
  const flyer = event.photoUrl ? null : flyerParts(event.startsAt);
  const hydrated = useHydrated();
  return (
    <div
      className="hangout-hero"
      style={{ ['--vibe' as string]: style.tint, ['--vibe-ink' as string]: style.ink }}
    >
      {event.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- user photo from Storage, size unknown
        <img src={event.photoUrl} alt="" />
      ) : (
        <div className="flyer">
          <span className="flyer-day">{flyer?.day}</span>
          <span className="flyer-time">{flyer?.time}</span>
        </div>
      )}
      {hydrated && isLive(event.startsAt, event.endsAt) && (
        <span className="hangout-badge">
          <span className="hangout-live-dot" aria-hidden="true" />
          Happening now
        </span>
      )}
    </div>
  );
}

/** "From afisha.md · See the original listing ↗" on imported hangouts; nothing on people's own. */
export function SourceLine({ source }: { source: EventSource }) {
  if (!source) return null;
  return (
    <p className="hangout-source" data-testid="source-tag">
      <span className="hangout-source-tag">From {source.name}</span>
      {source.url && (
        <a href={source.url} target="_blank" rel="noopener noreferrer">
          See the original listing ↗
        </a>
      )}
    </p>
  );
}

export function VibeLine({ event }: { event: Pick<PublicEventDetail, 'vibe' | 'startsAt' | 'endsAt'> }) {
  return (
    <p className="hangout-meta">
      {event.vibe && (
        <VibeStamp vibe={event.vibe} />
      )}
      <span>
        <EventWhen startsAt={event.startsAt} endsAt={event.endsAt} range />
      </span>
    </p>
  );
}

export function MapSection({
  latitude,
  longitude,
  approximate,
  vibe,
  children,
}: {
  latitude: number;
  longitude: number;
  approximate: boolean;
  vibe: string | null;
  children?: ReactNode;
}) {
  return (
    <section className="hangout-section" aria-label="Where">
      <h2>Where</h2>
      {children}
      {approximate && <p className="muted">Approximate area. The exact spot shows once you join.</p>}
      <div className="hangout-map-wrap">
        <HangoutMap latitude={latitude} longitude={longitude} approximate={approximate} vibe={vibe} />
      </div>
    </section>
  );
}

type Props = {
  event: PublicEventDetail;
  onJoin: () => void;
  joining: boolean;
  /** Signed in and the full view is on its way: a neutral, disabled button instead of "Sign in to join". */
  loadingSignedIn?: boolean;
  error: string | null;
};

/** The logged-out view: the hangout itself and no people (no host, attendees or chat), plus Sign in to join. */
export function PublicHangout({ event, onJoin, joining, loadingSignedIn = false, error }: Props) {
  return (
    <article className="hangout">
      <Hero event={event} />
      <div className="hangout-layout">
        <div className="hangout-main">
          <h1 className="hangout-title">{event.title}</h1>
          <VibeLine event={event} />
          {event.business?.verified && <p className="hangout-business">Verified business: {event.business.name}</p>}
          <SourceLine source={event.source} />

          {event.description && (
            <section className="hangout-section" aria-label="About">
              <h2>About</h2>
              <p className="hangout-description">{event.description}</p>
            </section>
          )}

          <MapSection latitude={event.latitude} longitude={event.longitude} approximate vibe={event.vibe} />
        </div>

        <aside className="hangout-card">
          <p className="hangout-card-when">
            <EventWhen startsAt={event.startsAt} endsAt={event.endsAt} range />
          </p>
          <p className="hangout-card-going">{event.goingCount} going</p>
          <button type="button" className="btn hangout-cta" onClick={onJoin} disabled={joining || loadingSignedIn}>
            {joining ? 'Joining…' : loadingSignedIn ? 'Loading…' : 'Sign in to join'}
          </button>
          {error && (
            <p className="error hangout-error" role="alert">
              {error}
            </p>
          )}
          <p className="hangout-note">Host, who&apos;s going and the chat show after you sign in</p>
        </aside>
      </div>
    </article>
  );
}
