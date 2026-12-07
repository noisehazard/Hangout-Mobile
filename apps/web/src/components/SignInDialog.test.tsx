import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithOAuth: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
};
vi.mock('@/lib/supabase/browser', () => ({
  getBrowserSupabase: () => ({ auth }),
}));

import { SignInDialog } from './SignInDialog';

beforeEach(() => {
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
  auth.signInWithOAuth.mockResolvedValue({ error: null });
  auth.signInWithPassword.mockResolvedValue({ error: null });
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
});

async function toPassword(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Use a password instead' }));
  await user.type(screen.getByLabelText('Email'), 'a@b.co');
  await user.type(screen.getByLabelText('Password'), 'correct horse');
}

async function toCodeStep(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/email/i), 'a@b.co');
  await user.click(screen.getByRole('button', { name: /send code/i }));
}

describe('SignInDialog', () => {
  it('renders nothing when closed', () => {
    render(<SignInDialog open={false} onClose={vi.fn()} onSignedIn={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends the code with shouldCreateUser: true', async () => {
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await toCodeStep(user);
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'a@b.co',
      options: { shouldCreateUser: true },
    });
    expect(await screen.findByLabelText(/code/i)).toBeInTheDocument();
  });

  it('shows the invalid/expired copy for a wrong code and stays open', async () => {
    const user = userEvent.setup();
    const onSignedIn = vi.fn();
    auth.verifyOtp.mockResolvedValue({
      error: { message: 'x', status: 403, code: 'otp_expired' },
    });
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={onSignedIn} />);
    await toCodeStep(user);
    await user.type(await screen.findByLabelText(/code/i), '000000');
    await user.click(screen.getByRole('button', { name: /verify/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not valid or has expired.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it('"Send a new code" sends again', async () => {
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await toCodeStep(user);
    await user.click(await screen.findByRole('button', { name: /send a new code/i }));
    expect(auth.signInWithOtp).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('status')).toHaveTextContent(/new code/i);
  });

  it('"Use a different email" returns to the email step', async () => {
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await toCodeStep(user);
    await user.click(await screen.findByRole('button', { name: /use a different email/i }));
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it('calls onSignedIn once after a successful verify', async () => {
    const user = userEvent.setup();
    const onSignedIn = vi.fn();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={onSignedIn} />);
    await toCodeStep(user);
    await user.type(await screen.findByLabelText(/code/i), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));
    await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: 'a@b.co',
      token: '123456',
      type: 'email',
    });
  });

  it('closes with the Close button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<SignInDialog open onClose={onClose} onSignedIn={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('Continue with Google sends you to Google and back to this page', async () => {
    window.history.pushState({}, '', '/e/abc?x=1');
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/e/abc?x=1')}`,
      },
    });
  });

  it('a Google failure shows the generic error and stays open', async () => {
    auth.signInWithOAuth.mockResolvedValue({
      error: { message: 'provider is not enabled', status: 400 },
    });
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('signs in with email and password', async () => {
    const onSignedIn = vi.fn();
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={onSignedIn} />);
    await toPassword(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: 'correct horse',
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it('a wrong password says so and points to the code', async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: { message: 'x', status: 400, code: 'invalid_credentials' },
    });
    const onSignedIn = vi.fn();
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={onSignedIn} />);
    await toPassword(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Wrong email or password. No password yet, or forgot it? Sign in with a code instead.',
    );
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it('refuses a password shorter than 8 characters before calling Supabase', async () => {
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Use a password instead' }));
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use at least 8 characters.');
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('creating an account emails a code, and the code confirms the sign-up', async () => {
    const onSignedIn = vi.fn();
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={onSignedIn} />);
    await toPassword(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: 'correct horse',
      options: {
        emailRedirectTo: expect.stringContaining('/auth/callback?next='),
      },
    });
    await user.type(await screen.findByLabelText(/code/i), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: 'a@b.co',
      token: '123456',
      type: 'signup',
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it('creating an account signs you straight in when no confirmation is needed', async () => {
    auth.signUp.mockResolvedValue({
      data: { session: { access_token: 't' } },
      error: null,
    });
    const onSignedIn = vi.fn();
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={onSignedIn} />);
    await toPassword(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('"Use a code instead" goes back to the code form', async () => {
    const user = userEvent.setup();
    render(<SignInDialog open onClose={vi.fn()} onSignedIn={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Use a password instead' }));
    await user.click(screen.getByRole('button', { name: 'Use a code instead' }));
    expect(screen.getByRole('button', { name: /send code/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });
});
