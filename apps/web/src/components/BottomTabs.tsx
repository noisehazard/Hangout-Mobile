'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { useSession, useSignInDialog } from './SessionProvider';

/** Phone navigation. Create, Friends and You need an account; signed out they open the sign-in dialog. */
export function BottomTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const { session } = useSession();
  const openSignIn = useSignInDialog();
  const signedIn = !!session && !session.user.is_anonymous;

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
          // Only a plain left click while signed out is intercepted; modified clicks open normally.
          if (signedIn || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openSignIn(() => router.push('/create'));
        }}
      >
        Create
      </Link>
      <Link
        href="/friends"
        className="tab"
        aria-current={pathname === '/friends' ? 'page' : undefined}
        onClick={(e) => {
          if (signedIn || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openSignIn(() => router.push('/friends'));
        }}
      >
        Friends
      </Link>
      <Link
        href="/you"
        className="tab"
        aria-current={pathname === '/you' ? 'page' : undefined}
        onClick={(e) => {
          if (signedIn || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openSignIn(() => router.push('/you'));
        }}
      >
        You
      </Link>
    </nav>
  );
}
