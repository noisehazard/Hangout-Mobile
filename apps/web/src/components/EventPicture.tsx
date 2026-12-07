'use client';

import type { EventSource } from '@hangout/shared';
import Image from 'next/image';
import { useState } from 'react';

import { flyerParts } from '@/lib/event-time';

type Props = {
  photoUrl: string | null;
  source: EventSource | undefined;
  startsAt: string;
  /** The rendered width hint for the listing image (next/image `sizes`). */
  sizes: string;
  /** Above the fold (the hangout page's hero): load at once instead of lazily. */
  eager?: boolean;
};

/**
 * The hangout's own photo; else, for an imported hangout, its listing's image, fetched by the
 * website's image proxy (visitors never contact the source site); else, or if that image fails,
 * the typeset flyer. Fills a positioned parent.
 */
export function EventPicture({ photoUrl, source, startsAt, sizes, eager = false }: Props) {
  const [listingFailed, setListingFailed] = useState(false);
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- user photo from Storage, size unknown
    return <img src={photoUrl} alt="" loading={eager ? 'eager' : 'lazy'} />;
  }
  const listing = source?.imageUrl;
  if (listing && !listingFailed) {
    return (
      <Image
        src={listing}
        alt=""
        fill
        sizes={sizes}
        priority={eager}
        onError={() => setListingFailed(true)}
        data-testid="listing-image"
      />
    );
  }
  const flyer = flyerParts(startsAt);
  return (
    <div className="flyer">
      <span className="flyer-day">{flyer.day}</span>
      <span className="flyer-time">{flyer.time}</span>
    </div>
  );
}
