'use client';

import type { Me } from '@hangout/shared';
import type { Session } from '@supabase/supabase-js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { getBrowserSupabase } from '@/lib/supabase/browser';

import { SignInDialog } from './SignInDialog';

type SessionValue = {
  session: Session | null;
  me: Me | null;
  loading: boolean;
  signOut(): Promise<void>;
  /** Replaces the cached profile, e.g. with the `Me` that `updateMe` returned. */
  setMe(me: Me): void;
};

type Internal = SessionValue & {
  /** Opens the sign-in dialog; `onDone` runs once after a successful sign-in and is dropped if the dialog closes. */
  openSignIn(onDone?: () => void): void;
};

const Ctx = createContext<Internal | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const pending = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    const auth = getBrowserSupabase().auth;
    let live = true;
    auth
      .getSession()
      .then(({ data }) => {
        if (!live) return;
        setSession((current) => current ?? data.session);
        if (!data.session) setLoading(false);
      })
      .catch(() => live && setLoading(false)); // treat as signed out
    const { data } = auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setMe(null);
        setLoading(false);
      }
    });
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    api.getMe().then(
      (next) => {
        if (!live) return;
        setMe(next);
        setLoading(false);
      },
      () => live && setLoading(false),
    );
    return () => {
      live = false;
    };
  }, [userId]);

  const signOut = useCallback(async () => {
    await getBrowserSupabase().auth.signOut();
  }, []);

  const openSignIn = useCallback((onDone?: () => void) => {
    pending.current = onDone;
    setDialogOpen(true);
  }, []);

  const close = useCallback(() => {
    pending.current = undefined;
    setDialogOpen(false);
  }, []);

  const signedIn = useCallback(() => {
    const action = pending.current;
    pending.current = undefined;
    setDialogOpen(false);
    action?.();
  }, []);

  const value = useMemo(
    () => ({ session, me, loading, signOut, setMe, openSignIn }),
    [session, me, loading, signOut, openSignIn],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <SignInDialog open={dialogOpen} onClose={close} onSignedIn={signedIn} />
    </Ctx.Provider>
  );
}

function useInternal(): Internal {
  const value = useContext(Ctx);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}

export function useSession(): SessionValue {
  const { session, me, loading, signOut, setMe } = useInternal();
  return { session, me, loading, signOut, setMe };
}

export function useSignInDialog(): (onDone?: () => void) => void {
  return useInternal().openSignIn;
}
