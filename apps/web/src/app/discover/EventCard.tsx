import type { EventCard as SignedInCard, PublicEventCard } from '@hangout/shared';
import Link from 'next/link';

import { flyerParts, isLive, whenLabel } from '@/lib/event-time';
import { friendsLabel } from '@/lib/friends-label';
import { distanceKm, formatDistance, type LatLng } from '@/lib/geo';
import { VibeStamp } from '@/components/VibeStamp';
import { vibeStyle } from '@/lib/vibe-style';

type Props = {
  event: PublicEventCard | SignedInCard;
  /** The search centre the distance is measured from; null hides the distance. */
  center: LatLng | null;
  highlighted?: boolean;
  /** The grid card is the one a pin click scrolls to; only it carries the DOM id (no duplicates). */
  anchor?: boolean;
  onHover?: (id: string | null) => void;
};

const hasHost = (e: PublicEventCard | SignedInCard): e is SignedInCard => 'host' in e;

export function EventCard({ event, center, highlighted = false, anchor = false, onHover }: Props) {
  const style = vibeStyle(event.vibe);
  const flyer = event.photoUrl ? null : flyerParts(event.startsAt);
  const live = isLive(event.startsAt, event.endsAt);
  const distance = center ? formatDistance(distanceKm(center, { lat: event.latitude, lng: event.longitude })) : null;
  const signedIn = hasHost(event) ? event : null;
  const friends = signedIn ? friendsLabel(signedIn.friendsGoing, event.startsAt, event.endsAt) : null;
  const going = `${event.goingCount} going${friends ? ` · ${friends}` : ''}`;

  return (
    <article
      id={anchor ? `card-${event.id}` : undefined}
      className="discover-card"
      data-highlighted={highlighted || undefined}
      onMouseEnter={() => onHover?.(event.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <Link href={`/e/${event.id}`} className="discover-card-link" onFocus={() => onHover?.(event.id)}>
        <div className="discover-card-media" style={{ ['--vibe' as string]: style.tint, ['--vibe-ink' as string]: style.ink }}>
          {event.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- user photo from Storage, size unknown
            <img src={event.photoUrl} alt="" loading="lazy" />
          ) : (
            <div className="flyer">
              <span className="flyer-day">{flyer?.day}</span>
              <span className="flyer-time">{flyer?.time}</span>
            </div>
          )}
          {live && (
            <span className="discover-badge discover-badge-live">
              <span className="live-dot" aria-hidden="true" />
              Happening now
            </span>
          )}
          {event.business?.verified && (
            <span className="discover-badge discover-badge-business">Verified: {event.business.name}</span>
          )}
          {event.source && (
            <span className="discover-badge discover-badge-source" data-testid="source-tag">
              From {event.source.name}
            </span>
          )}
        </div>

        <div className="discover-card-body">
          <div className="discover-card-title-row">
            <h3 className="discover-card-title">{event.title}</h3>
            {signedIn && (
              <span
                className="discover-host"
                role="img"
                data-testid="host"
                aria-label={`Hosted by ${signedIn.host.handle ? `@${signedIn.host.handle}` : 'a member'}`}
              >
                {signedIn.host.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
                  <img src={signedIn.host.avatarUrl} alt="" width={28} height={28} />
                ) : (
                  (signedIn.host.handle ?? '?').slice(0, 1).toUpperCase()
                )}
              </span>
            )}
          </div>
          <p className="discover-card-meta">
            {event.vibe && (
              <>
                <VibeStamp vibe={event.vibe} />{' '}
              </>
            )}
            {live ? 'Happening now' : whenLabel(event.startsAt, event.endsAt)}
          </p>
          <p className="discover-card-meta">
            {distance && <span>{distance} · </span>}
            <span className="discover-card-going">{going}</span>
          </p>
        </div>
      </Link>
    </article>
  );
}
