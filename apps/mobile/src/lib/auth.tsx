import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Session } from '@supabase/supabase-js';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

const GOOGLE_WEB_CLIENT_ID =
  '447719789441-l0humk1f08a88jvv2plejt46o2ulvtvt.apps.googleusercontent.com';

export const googleSignInAvailable =
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

function loadGoogleSignin() {
  // Deliberately lazy: the native module is absent in Expo Go, so a static
  // import would crash the app at load rather than at the point of use.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-google-signin/google-signin')
    .GoogleSignin as typeof import('@react-native-google-signin/google-signin').GoogleSignin;
}

export type Profile = {
  id: string;
  handle: string;
  avatarUrl: string | null;
  isAnonymous: boolean;
  verified: boolean;
  isAdmin: boolean;
  bio: string | null;
};

type AuthValue = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  linkEmail: (email: string) => Promise<void>;
  verifyEmailOtp: (email: string, token: string) => Promise<void>;
  linkGoogle: () => Promise<void>;
  updateHandle: (handle: string) => Promise<void>;
  updateAvatar: (url: string | null) => Promise<void>;
  /** Blank text clears the bio. */
  updateBio: (bio: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

async function loadProfile(session: Session | null, setProfile: (p: Profile | null) => void): Promise<void> {
  if (!session) {
    setProfile(null);
    return;
  }
  const { data, error } = await supabase
    .from('profiles')
    .select('id, handle, avatar_url, is_anonymous, verified, is_admin, bio')
    .eq('id', session.user.id)
    .single();
  if (error) {
    console.warn('Failed to load profile', error);
    return;
  }
  if (data) {
    setProfile({
      id: data.id,
      handle: data.handle,
      avatarUrl: data.avatar_url,
      isAnonymous: data.is_anonymous,
      verified: data.verified,
      isAdmin: data.is_admin,
      bio: data.bio ?? null,
    });
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        console.warn('Auth bootstrap failed', error);
      }
      let current = data.session;
      if (!current) {
        const { data: anon, error: anonError } = await supabase.auth.signInAnonymously();
        if (anonError) {
          console.warn('Auth bootstrap failed', anonError);
        }
        current = anon.session;
      }
      if (active) {
        setSession(current);
        setLoading(false);
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') {
        supabase.auth.signInAnonymously().catch((e) =>
          console.warn('Re-anonymize failed', e),
        );
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadProfile(session, (p) => {
      if (active) setProfile(p);
    });
    return () => {
      active = false;
    };
  }, [session]);

  const value: AuthValue = {
    session,
    profile,
    loading,
    linkEmail: async (email) => {
      const { error } = await supabase.auth.updateUser({ email });
      if (error) throw error;
    },
    verifyEmailOtp: async (email, token) => {
      const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email_change' });
      if (error) throw error;
      await loadProfile(session, setProfile);
    },
    linkGoogle: async () => {
      if (!googleSignInAvailable) {
        throw new Error('Google sign-in needs the installed app, not Expo Go.');
      }
      const GoogleSignin = loadGoogleSignin();
      GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const result = await GoogleSignin.signIn();
      const idToken = result.data?.idToken;
      if (!idToken) throw new Error('Google sign-in was cancelled.');
      const { error } = await supabase.auth.linkIdentity({ provider: 'google', token: idToken });
      if (error) throw error;
      await loadProfile(session, setProfile);
    },
    updateHandle: async (handle) => {
      if (!session) return;
      const { error } = await supabase.from('profiles').update({ handle }).eq('id', session.user.id);
      if (error) throw error;
      setProfile((p) => (p ? { ...p, handle } : p));
    },
    updateAvatar: async (url) => {
      if (!session) return;
      const { error } = await supabase
        .from('profiles')
        .update({ avatar_url: url })
        .eq('id', session.user.id);
      if (error) throw error;
      setProfile((p) => (p ? { ...p, avatarUrl: url } : p));
    },
    updateBio: async (bio) => {
      if (!session) return;
      const clean = bio.trim() === '' ? null : bio.trim();
      const { error } = await supabase.from('profiles').update({ bio: clean }).eq('id', session.user.id);
      if (error) throw error;
      setProfile((p) => (p ? { ...p, bio: clean } : p));
    },
    signOut: async () => {
      await supabase.auth.signOut();
    },
    refreshProfile: async () => {
      await loadProfile(session, setProfile);
    },
    deleteAccount: async () => {
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw error;
      await supabase.auth.signOut();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
