'use client';

import { type FormEvent, useEffect, useState } from 'react';

import { GENERIC, passwordFailureMessage, sendFailureMessage, verifyFailureMessage } from '@/lib/otp-errors';
import { getBrowserSupabase } from '@/lib/supabase/browser';

type Step = 'email' | 'password' | 'code';
/** A code from "Send code" signs in; a code after "Create account" confirms the new account. */
type CodeType = 'email' | 'signup';

const MIN_PASSWORD = 8;

type Props = { open: boolean; onClose: () => void; onSignedIn: () => void };

/**
 * Sign-in: Google, an emailed code (creates the account on first use), or email and password.
 * Remounts on each open so state starts fresh.
 */
/** Where Supabase returns the visitor after Google or an emailed link: back to this page. */
function callbackUrl(): string {
  const next = window.location.pathname + window.location.search;
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
}

export function SignInDialog({ open, ...rest }: Props) {
  return open ? <SignInPanel {...rest} /> : null;
}

function SignInPanel({ onClose, onSignedIn }: Omit<Props, 'open'>) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codeType, setCodeType] = useState<CodeType>('email');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
    } catch {
      setError(GENERIC);
    } finally {
      setBusy(false);
    }
  }

  function requestCode(resent: boolean) {
    return run(async () => {
      const { error: err } = await getBrowserSupabase().auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
      });
      if (err) {
        setError(sendFailureMessage(err, { signUp: true }));
        return;
      }
      setCode('');
      setCodeType('email');
      setStep('code');
      if (resent) setInfo('We sent a new code.');
    });
  }

  function google() {
    return run(async () => {
      const { error: err } = await getBrowserSupabase().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: callbackUrl() },
      });
      // On success the browser is already on its way to Google.
      if (err) setError(GENERIC);
    });
  }

  function passwordSignIn(e: FormEvent) {
    e.preventDefault();
    return run(async () => {
      const { error: err } = await getBrowserSupabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (err) {
        setError(passwordFailureMessage(err));
        return;
      }
      onSignedIn();
    });
  }

  function createAccount() {
    if (password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }
    return run(async () => {
      const { data, error: err } = await getBrowserSupabase().auth.signUp({
        email: email.trim(),
        password,
        // If the confirmation email carries a link rather than a code, the link lands here too.
        options: { emailRedirectTo: callbackUrl() },
      });
      if (err) {
        setError(passwordFailureMessage(err));
        return;
      }
      if (data.session) {
        onSignedIn();
        return;
      }
      // Supabase emails a confirmation code. An email that already has an account gets no code;
      // the hint below covers that case without saying whether the account exists.
      setCode('');
      setCodeType('signup');
      setStep('code');
    });
  }

  function sendCode(e: FormEvent) {
    e.preventDefault();
    return requestCode(false);
  }

  function verify(e: FormEvent) {
    e.preventDefault();
    return run(async () => {
      const { error: err } = await getBrowserSupabase().auth.verifyOtp({
        email: email.trim(),
        token: code.trim(),
        type: codeType,
      });
      if (err) {
        setError(verifyFailureMessage(err));
        return;
      }
      onSignedIn();
    });
  }

  const errorLine = error && (
    <p role="alert" className="error">
      {error}
    </p>
  );

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="signin-title">
        <button type="button" className="dialog-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2 id="signin-title">Sign in to Hangout</h2>
        {step !== 'code' && (
          <>
            <button
              type="button"
              className="btn-ghost signin-google"
              disabled={busy}
              onClick={() => void google()}
            >
              Continue with Google
            </button>
            <p className="signin-or" aria-hidden="true">
              or
            </p>
          </>
        )}
        {step === 'password' ? (
          <form onSubmit={passwordSignIn}>
            <label htmlFor="signin-email">Email</label>
            <input
              id="signin-email"
              className="field"
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <label htmlFor="signin-password">Password</label>
            <input
              id="signin-password"
              className="field"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {errorLine}
            <button className="btn" type="submit" disabled={busy}>
              Sign in
            </button>
            <p className="links">
              <button type="button" className="link" disabled={busy} onClick={() => void createAccount()}>
                Create account
              </button>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep('email');
                }}
              >
                Use a code instead
              </button>
            </p>
          </form>
        ) : step === 'email' ? (
          <form onSubmit={sendCode}>
            <label htmlFor="signin-email">Email</label>
            <input
              id="signin-email"
              className="field"
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {errorLine}
            <button className="btn" type="submit" disabled={busy}>
              Send code
            </button>
            <p className="links">
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep('password');
                }}
              >
                Use a password instead
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={verify}>
            <p>
              {codeType === 'signup'
                ? `We sent a code to ${email} to confirm your new account. If this email already has an account, sign in instead.`
                : `We sent a code to ${email}.`}
            </p>
            <label htmlFor="signin-code">Code</label>
            <input
              id="signin-code"
              className="field"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            {info && <p role="status">{info}</p>}
            {errorLine}
            <button className="btn" type="submit" disabled={busy}>
              Verify
            </button>
            <p className="links">
              {codeType === 'email' && (
                <button type="button" className="link" disabled={busy} onClick={() => requestCode(true)}>
                  Send a new code
                </button>
              )}
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setStep('email');
                }}
              >
                Use a different email
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
