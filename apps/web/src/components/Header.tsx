'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useSession, useSignInDialog } from './SessionProvider';
import { useRequireAuth } from './useRequireAuth';

function AvatarMenu() {
  const { me, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const initial = (me?.handle ?? '?').slice(0, 1).toUpperCase();
  return (
    <div className="avatar-menu" ref={ref}>
      <button
        type="button"
        className="avatar"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {me?.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote avatar of unknown size
          <img src={me.avatarUrl} alt="" width={36} height={36} />
        ) : (
          initial
        )}
      </button>
      {open && (
        <div className="menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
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
        Hangout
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
          <AvatarMenu />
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
