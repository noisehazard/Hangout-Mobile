import type { Metadata } from 'next';

import { FriendsView } from './FriendsView';

export const metadata: Metadata = { title: 'Friends', robots: { index: false } };

export default function FriendsPage() {
  return <FriendsView />;
}
