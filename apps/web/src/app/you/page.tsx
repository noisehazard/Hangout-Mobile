import type { Metadata } from 'next';

import { YouView } from './YouView';

export const metadata: Metadata = { title: 'You', robots: { index: false } };

export default function YouPage() {
  return <YouView />;
}
