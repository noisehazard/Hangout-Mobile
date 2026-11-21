import type { Metadata } from 'next';

import { CreateView } from './CreateView';

export const metadata: Metadata = { title: 'Create a hangout', robots: { index: false } };

export default function CreatePage() {
  return <CreateView />;
}
