'use client';

import { useCallback } from 'react';

import { useSession, useSignInDialog } from './SessionProvider';

/**
 * Returns a gate: signed in runs `action` now; signed out opens the sign-in dialog and runs it once after a
 * successful sign-in (dropped if the dialog is closed). Anonymous sessions count as signed out.
 */
export function useRequireAuth(): (action: () => Promise<void> | void) => void {
  const { session } = useSession();
  const openSignIn = useSignInDialog();
  const signedIn = !!session && !session.user.is_anonymous;
  return useCallback(
    (action) => {
      if (signedIn) void action();
      else openSignIn(() => void action());
    },
    [signedIn, openSignIn],
  );
}
