'use client';

import './event-form.css';

import { type ReactNode, useEffect, useRef } from 'react';

import { useSession } from './SessionProvider';
import { useRequireAuth } from './useRequireAuth';

type Props = {
  /** Shown under the prompt when the visitor closes the dialog without signing in, e.g. "Sign in to post a hangout". */
  prompt: string;
  children: ReactNode;
};

export function FormSkeleton({ label }: { label: string }) {
  return (
    <div className="event-page event-skeleton" role="status" aria-label={label}>
      <div className="event-skeleton-block" />
      <div className="event-skeleton-line" />
      <div className="event-skeleton-line" style={{ width: '55%' }} />
    </div>
  );
}

/**
 * Renders `children` only for a signed-in visitor. Signed out, it opens the sign-in dialog once and stays on the
 * page; the children appear as soon as the sign-in lands. Closing the dialog leaves a prompt to open it again.
 */
export function SignInRequired({ prompt, children }: Props) {
  const { session, loading } = useSession();
  const requireAuth = useRequireAuth();
  const signedIn = !!session && !session.user.is_anonymous;
  const asked = useRef(false);

  useEffect(() => {
    if (loading || signedIn || asked.current) return;
    asked.current = true;
    requireAuth(() => {}); // the page re-renders signed in; nothing else to run
  }, [loading, signedIn, requireAuth]);

  if (signedIn) return <>{children}</>;
  if (loading) return <FormSkeleton label="Loading" />;
  return (
    <div className="event-state">
      <span className="event-state-emoji" aria-hidden="true">
        👋
      </span>
      <p className="event-state-title">{prompt}</p>
      <button type="button" className="btn" onClick={() => requireAuth(() => {})}>
        Sign in
      </button>
    </div>
  );
}
