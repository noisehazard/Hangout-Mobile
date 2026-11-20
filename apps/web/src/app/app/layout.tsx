import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AppSession } from '@/components/AppSession';

/** Belt and braces with robots.ts: if a crawler reaches /app anyway, it must not index it. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppSession>
      <div className="page">{children}</div>
    </AppSession>
  );
}
