'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';

import { useSession, useSignInDialog } from './SessionProvider';

/** Phone navigation. You is the account entry; Friends is app-only for now. */
export function BottomTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const { session, me, signOut } = useSession();
  const openSignIn = useSignInDialog();
  const [sheet, setSheet] = useState(false);
  const signedIn = !!session && !session.user.is_anonymous;

  return (
    <>
      {sheet && signedIn && (
        <div className="tabs-sheet" role="menu" aria-label="Account">
          {me && <p>@{me.handle}</p>}
          <button
            type="button"
            role="menuitem"
            className="btn-ghost"
            onClick={() => {
              setSheet(false);
              void signOut();
            }}
          >
            Sign out
          </button>
          <p className="muted" style={{ marginTop: 'var(--space-sm)' }}>
            Profile — coming soon
          </p>
        </div>
      )}
      <nav className="bottom-tabs" aria-label="Main">
        <Link href="/" className="tab" aria-current={pathname === '/' ? 'page' : undefined}>
          Discover
        </Link>
        <Link
          href="/create"
          className="tab"
          aria-current={pathname === '/create' ? 'page' : undefined}
          onClick={(e) => {
            // Only a plain left click while signed out is intercepted; modified clicks open normally.
            if (signedIn || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            openSignIn(() => router.push('/create'));
          }}
        >
          Create
        </Link>
        <span className="tab tab-disabled" aria-disabled="true">
          Friends
          <small>Coming soon</small>
        </span>
        <button
          type="button"
          className="tab tab-button"
          aria-haspopup={signedIn ? 'menu' : 'dialog'}
          aria-expanded={signedIn ? sheet : undefined}
          onClick={() => (signedIn ? setSheet((v) => !v) : openSignIn())}
        >
          You
        </button>
      </nav>
    </>
  );
}
