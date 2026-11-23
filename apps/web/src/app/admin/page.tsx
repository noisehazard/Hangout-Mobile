import type { Metadata } from 'next';

import { AdminView } from './AdminView';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };

export default function AdminRoute() {
  return <AdminView />;
}
