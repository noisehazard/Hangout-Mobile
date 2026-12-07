'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { useSession, useSignInDialog } from './SessionProvider';
import { useRequireAuth } from './useRequireAuth';

/** Links to the You page; shows the avatar when there is one, otherwise the handle's initial. */
function YouLink() {
  const { me } = useSession();
  const initial = (me?.handle ?? '?').slice(0, 1).toUpperCase();
  return (
    <Link href="/you" className="avatar" aria-label="You">
      {me?.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
        <img src={me.avatarUrl} alt="" width={36} height={36} />
      ) : (
        initial
      )}
    </Link>
  );
}

export function Header() {
  const router = useRouter();
  const requireAuth = useRequireAuth();
  const openSignIn = useSignInDialog();
  const { session, loading } = useSession();
  const signedIn = !!session && !session.user.is_anonymous;

  return (
    <header className="site-header">
      <Link href="/" className="logo">
        hangout<span className="logo-dot">.</span>
      </Link>
      <div className="header-search" data-slot="search" />
      <div className="header-actions">
        <Link
          href="/friends"
          className="btn-ghost header-friends"
          onClick={(e) => {
            if (signedIn || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            openSignIn(() => router.push('/friends'));
          }}
        >
          Friends
        </Link>
        <button type="button" className="btn btn-small" onClick={() => requireAuth(() => router.push('/create'))}>
          + Create
        </button>
        {signedIn ? (
          <YouLink />
        ) : (
          !loading && (
            <button type="button" className="btn-ghost" onClick={() => openSignIn()}>
              Sign in
            </button>
          )
        )}
      </div>
    </header>
  );
}
