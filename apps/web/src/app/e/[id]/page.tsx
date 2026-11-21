import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { cache } from 'react';

import { absoluteWhen } from '@/lib/event-time';
import { clientIpFrom, fetchPublicEvent } from '@/lib/server-api';

import { HangoutView } from './HangoutView';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

// One API call per request, shared by generateMetadata and the page.
const load = cache(async (id: string, k: string | undefined) =>
  fetchPublicEvent(id, k, clientIpFrom(await headers())),
);

async function resolve({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const k = first(query.k);
  return { id, k, event: await load(id, k) };
}

// Link previews: the hangout only, never a person (no host, no attendees).
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { k, event } = await resolve(props);
  if (event === null) return { title: 'Hangout not found', robots: { index: false } };
  if (event === 'unavailable') return { title: { absolute: 'Hangout' } };

  const time = absoluteWhen(event.startsAt);
  const description = event.vibe ? `${event.vibe} · ${time}` : time;
  const images = event.photoUrl ? [{ url: event.photoUrl }] : undefined;
  return {
    title: event.title,
    description,
    openGraph: { type: 'website', siteName: 'Hangout', title: event.title, description, images },
    twitter: { card: images ? 'summary_large_image' : 'summary', title: event.title, description, images },
    // Only public hangouts belong in search results; one opened through a share token stays out.
    robots: k || event.visibility !== 'public' ? { index: false } : undefined,
  };
}

export default async function HangoutPage(props: Props) {
  const { id, k, event } = await resolve(props);
  return <HangoutView id={id} k={k} initial={event} />;
}
