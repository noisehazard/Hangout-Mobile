'use client';

import { type FormEvent, useEffect, useState } from 'react';

import { GENERIC, sendFailureMessage, verifyFailureMessage } from '@/lib/otp-errors';
import { getBrowserSupabase } from '@/lib/supabase/browser';

type Step = 'email' | 'code';

type Props = { open: boolean; onClose: () => void; onSignedIn: () => void };

/** Email-code sign-in. Creates the account on first use. Remounts on each open so state starts fresh. */
export function SignInDialog({ open, ...rest }: Props) {
  return open ? <SignInPanel {...rest} /> : null;
}

function SignInPanel({ onClose, onSignedIn }: Omit<Props, 'open'>) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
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
      setStep('code');
      if (resent) setInfo('We sent a new code.');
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
        type: 'email',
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
        {step === 'email' ? (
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
          </form>
        ) : (
          <form onSubmit={verify}>
            <p>We sent a code to {email}.</p>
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
              <button type="button" className="link" disabled={busy} onClick={() => requestCode(true)}>
                Send a new code
              </button>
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
