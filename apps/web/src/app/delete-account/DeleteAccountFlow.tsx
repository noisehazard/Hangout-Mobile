'use client';

import { ApiError, SUPPORT_EMAIL } from '@hangout/shared';
import { type FormEvent, useState } from 'react';

import { api } from '@/lib/api';
import { getBrowserSupabase } from '@/lib/supabase/browser';

type Step = 'explain' | 'email' | 'code' | 'confirm' | 'deleted';

export function DeleteAccountFlow() {
  const [step, setStep] = useState<Step>('explain');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  function sendCode(e: FormEvent) {
    e.preventDefault();
    return run(async () => {
      const { error: err } = await getBrowserSupabase().auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: false },
      });
      if (err) {
        setError(
          err.status === 429
            ? 'Too many attempts. Please wait a minute and try again.'
            : 'No verified account uses this email.',
        );
        return;
      }
      setStep('code');
    });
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
        setError('That code is not valid or has expired.');
        return;
      }
      setStep('confirm');
    });
  }

  function confirmDelete() {
    return run(async () => {
      try {
        await api.deleteMe();
      } catch (err) {
        setError(
          err instanceof ApiError && err.code === 'user_error'
            ? err.message
            : `Something went wrong. Please try again, or contact ${SUPPORT_EMAIL}.`,
        );
        return;
      }
      await getBrowserSupabase().auth.signOut();
      setStep('deleted');
    });
  }

  const errorLine = error && (
    <p role="alert" className="error">
      {error}
    </p>
  );

  if (step === 'explain') {
    return (
      <>
        <p>
          The easiest way is in the app: open <strong>You → Delete account</strong>.
        </p>
        <p>
          Deleting your account permanently removes your profile, hangouts, messages, friends and blocks. Nothing is
          kept.
        </p>
        <p>
          Anonymous accounts (no email) can only be deleted from the app. If you have a verified email, you can delete
          your account here instead. Need help? Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
        <button className="btn" onClick={() => setStep('email')}>
          Delete my account
        </button>
      </>
    );
  }

  if (step === 'email') {
    return (
      <form onSubmit={sendCode}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          className="field"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {errorLine}
        <button className="btn" type="submit" disabled={busy}>
          Send code
        </button>
      </form>
    );
  }

  if (step === 'code') {
    return (
      <form onSubmit={verify}>
        <p>We sent a code to {email}.</p>
        <label htmlFor="code">Code</label>
        <input
          id="code"
          className="field"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        {errorLine}
        <button className="btn" type="submit" disabled={busy}>
          Verify
        </button>
      </form>
    );
  }

  if (step === 'confirm') {
    return (
      <>
        <p>This permanently deletes your account and everything in it. It cannot be undone.</p>
        {errorLine}
        <button className="btn" onClick={confirmDelete} disabled={busy}>
          Permanently delete my account
        </button>
      </>
    );
  }

  return <p role="status">Your account has been deleted.</p>;
}
