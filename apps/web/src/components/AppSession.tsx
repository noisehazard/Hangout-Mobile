'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { getBrowserSupabase } from '@/lib/supabase/browser';

// Module-level so React StrictMode's double effect run shares one sign-in.
let pending: Promise<boolean> | undefined;

function ensureSession(): Promise<boolean> {
  pending ??= (async () => {
    const auth = getBrowserSupabase().auth;
    const { data } = await auth.getSession();
    if (data.session) return true;
    const { error } = await auth.signInAnonymously();
    return !error;
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}

/** Wraps /app/* only: makes sure the visitor has a (possibly anonymous) session before rendering. */
export function AppSession({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    let live = true;
    ensureSession().then(
      (ok) => live && setState(ok ? 'ready' : 'failed'),
      () => live && setState('failed'),
    );
    return () => {
      live = false;
    };
  }, []);

  if (state === 'loading') return <p className="muted">Loading…</p>;
  if (state === 'failed') return <p role="alert">Could not start a session. Please reload the page.</p>;
  return <>{children}</>;
}
