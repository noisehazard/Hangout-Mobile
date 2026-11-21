import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
};
const getMe = vi.fn();
let listener: ((event: string, session: unknown) => void) | undefined;

vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ auth }) }));
vi.mock('@/lib/api', () => ({ api: { getMe: () => getMe() } }));

import { SessionProvider } from './SessionProvider';
import { useRequireAuth } from './useRequireAuth';

const session = { access_token: 't', user: { id: 'u1', is_anonymous: false } };

beforeEach(() => {
  listener = undefined;
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.onAuthStateChange.mockImplementation((cb) => {
    listener = cb;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
  getMe.mockResolvedValue({ id: 'u1', handle: 'h', verified: true, isAdmin: false, avatarUrl: null, isAnonymous: false });
});

function Probe({ action, other }: { action: () => void; other?: () => void }) {
  const requireAuth = useRequireAuth();
  return (
    <>
      <button onClick={() => requireAuth(action)}>go</button>
      {other && <button onClick={() => requireAuth(other)}>go other</button>}
    </>
  );
}

async function setup(action: () => void, other?: () => void) {
  const user = userEvent.setup();
  render(
    <SessionProvider>
      <Probe action={action} other={other} />
    </SessionProvider>,
  );
  await screen.findByRole('button', { name: 'go' });
  await vi.waitFor(() => expect(auth.getSession).toHaveBeenCalled());
  return user;
}

async function submitEmail(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText(/email/i), 'a@b.co');
  await user.click(screen.getByRole('button', { name: /send code/i }));
}

async function submitCode(user: ReturnType<typeof userEvent.setup>) {
  await user.clear(await screen.findByLabelText(/code/i));
  await user.type(screen.getByLabelText(/code/i), '123456');
  await user.click(screen.getByRole('button', { name: /verify/i }));
}

describe('useRequireAuth', () => {
  it('runs the action straight away when signed in', async () => {
    auth.getSession.mockResolvedValue({ data: { session } });
    const action = vi.fn();
    const user = await setup(action);
    await vi.waitFor(() => expect(getMe).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'go' }));
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('queues the action while signed out, ignores a failed verify, then runs it once after success', async () => {
    const action = vi.fn();
    const user = await setup(action);
    await user.click(screen.getByRole('button', { name: 'go' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();

    await submitEmail(user);
    auth.verifyOtp.mockResolvedValueOnce({ error: { message: 'x', status: 403, code: 'otp_expired' } });
    await submitCode(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(/not valid or has expired/);
    expect(action).not.toHaveBeenCalled();

    await submitCode(user);
    await vi.waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // A later auth event must not replay it.
    listener?.('SIGNED_IN', session);
    await vi.waitFor(() => expect(getMe).toHaveBeenCalled());
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('drops the queued action when the dialog is closed', async () => {
    const action = vi.fn();
    const second = vi.fn();
    const user = await setup(action, second);
    await user.click(screen.getByRole('button', { name: 'go' }));
    await user.click(await screen.findByRole('button', { name: /close/i }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // A different action requested later must be the only one that runs.
    await user.click(screen.getByRole('button', { name: 'go other' }));
    await submitEmail(user);
    await submitCode(user);
    await vi.waitFor(() => expect(second).toHaveBeenCalledTimes(1));
    expect(action).not.toHaveBeenCalled();
  });

  it('does not run a dropped action when a verify that was in flight at close time succeeds', async () => {
    const action = vi.fn();
    const user = await setup(action);
    await user.click(screen.getByRole('button', { name: 'go' }));
    await submitEmail(user);
    let resolveVerify!: (v: { error: null }) => void;
    auth.verifyOtp.mockReturnValueOnce(new Promise((r) => (resolveVerify = r)));
    await submitCode(user);
    await user.click(screen.getByRole('button', { name: /close/i }));
    expect(screen.queryByRole('dialog')).toBeNull();

    resolveVerify({ error: null }); // sign-in completes after the dialog was closed, with no new action queued
    await vi.waitFor(() => expect(auth.verifyOtp).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(action).not.toHaveBeenCalled();
  });
});
