import type { ReactNode } from 'react';

import { AppSession } from '@/components/AppSession';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppSession>
      <div className="page">{children}</div>
    </AppSession>
  );
}
