'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { useRequireAuth } from './useRequireAuth';

/** Phone navigation. Friends and You are app-only for now. */
export function BottomTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const requireAuth = useRequireAuth();

  return (
    <nav className="bottom-tabs" aria-label="Main">
      <Link href="/" className="tab" aria-current={pathname === '/' ? 'page' : undefined}>
        Discover
      </Link>
      <Link
        href="/create"
        className="tab"
        aria-current={pathname === '/create' ? 'page' : undefined}
        onClick={(e) => {
          e.preventDefault();
          requireAuth(() => router.push('/create'));
        }}
      >
        Create
      </Link>
      <span className="tab tab-disabled" aria-disabled="true">
        Friends
        <small>Coming soon</small>
      </span>
      <span className="tab tab-disabled" aria-disabled="true">
        You
        <small>Coming soon</small>
      </span>
    </nav>
  );
}
