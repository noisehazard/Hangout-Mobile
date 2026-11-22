import type { Metadata } from 'next';

import { ProfileView } from './ProfileView';

// People are never in link previews or search results.
export const metadata: Metadata = { title: 'Profile', robots: { index: false } };

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProfileView id={id} />;
}
