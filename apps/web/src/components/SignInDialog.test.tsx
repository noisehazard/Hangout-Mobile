import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { signInWithOtp: vi.fn(), verifyOtp: vi.fn() };
vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ auth }) }));

import { SignInDialog } from './SignInDialog';

beforeEach(() => {
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
});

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
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@b.co', options: { shouldCreateUser: true } });
    expect(await screen.findByLabelText(/code/i)).toBeInTheDocument();
  });

  it('shows the invalid/expired copy for a wrong code and stays open', async () => {
    const user = userEvent.setup();
    const onSignedIn = vi.fn();
    auth.verifyOtp.mockResolvedValue({ error: { message: 'x', status: 403, code: 'otp_expired' } });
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
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '123456', type: 'email' });
  });

  it('closes with the Close button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<SignInDialog open onClose={onClose} onSignedIn={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
