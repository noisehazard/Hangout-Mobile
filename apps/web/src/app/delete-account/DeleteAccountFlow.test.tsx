import { ApiError } from '@hangout/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
};
const deleteMe = vi.fn();

vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ auth }) }));
vi.mock('@/lib/api', () => ({ api: { deleteMe: () => deleteMe() } }));

import { DeleteAccountFlow } from './DeleteAccountFlow';

async function toEmailStep(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /delete my account/i }));
}

async function sendCode(user: ReturnType<typeof userEvent.setup>, email = 'a@b.co') {
  await toEmailStep(user);
  await user.type(screen.getByLabelText(/email/i), email);
  await user.click(screen.getByRole('button', { name: /send code/i }));
}

async function enterCode(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/code/i), '123456');
  await user.click(screen.getByRole('button', { name: /verify/i }));
}

beforeEach(() => {
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
  auth.signOut.mockResolvedValue({ error: null });
  deleteMe.mockResolvedValue(undefined);
});

describe('DeleteAccountFlow', () => {
  it('does not create an account for unknown email', async () => {
    const user = userEvent.setup();
    auth.signInWithOtp.mockResolvedValue({
      error: { message: 'Signups not allowed for otp', status: 422, code: 'otp_disabled' },
    });
    render(<DeleteAccountFlow />);
    await sendCode(user, 'nobody@example.com');

    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'nobody@example.com',
      options: { shouldCreateUser: false },
    });
    expect(await screen.findByText('No verified account uses this email.')).toBeInTheDocument();
  });

  it('verifies the code then asks for confirmation', async () => {
    const user = userEvent.setup();
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await enterCode(user);

    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '123456', type: 'email' });
    expect(await screen.findByText(/this permanently deletes/i)).toBeInTheDocument();
    expect(deleteMe).not.toHaveBeenCalled();
  });

  it('signs out and shows confirmation after delete', async () => {
    const user = userEvent.setup();
    const order: string[] = [];
    deleteMe.mockImplementation(async () => void order.push('deleteMe'));
    auth.signOut.mockImplementation(async () => {
      order.push('signOut');
      return { error: null };
    });
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await enterCode(user);
    await user.click(await screen.findByRole('button', { name: /permanently delete/i }));

    expect(await screen.findByText('Your account has been deleted.')).toBeInTheDocument();
    expect(order).toEqual(['deleteMe', 'signOut']);
  });

  it('shows the server message when delete fails with user_error', async () => {
    const user = userEvent.setup();
    deleteMe.mockRejectedValue(new ApiError('user_error', 'Please try again in a minute.', 400));
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await enterCode(user);
    await user.click(await screen.findByRole('button', { name: /permanently delete/i }));

    expect(await screen.findByText('Please try again in a minute.')).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('shows the rate-limit copy on 429', async () => {
    const user = userEvent.setup();
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'rate limit', status: 429, code: 'over_email_send_rate_limit' } });
    render(<DeleteAccountFlow />);
    await sendCode(user);

    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
  });

  it('shows generic copy, not "no account", for a transient send error', async () => {
    const user = userEvent.setup();
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'fetch failed', status: 0, code: undefined } });
    render(<DeleteAccountFlow />);
    await sendCode(user);

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText('No verified account uses this email.')).not.toBeInTheDocument();
  });

  it('shows generic copy when sending throws instead of returning an error', async () => {
    const user = userEvent.setup();
    auth.signInWithOtp.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<DeleteAccountFlow />);
    await sendCode(user);

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send code/i })).toBeEnabled();
  });

  it('says the code is invalid only for an invalid or expired token', async () => {
    const user = userEvent.setup();
    auth.verifyOtp.mockResolvedValueOnce({ error: { message: 'x', status: 403, code: 'otp_expired' } });
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await enterCode(user);
    expect(await screen.findByText('That code is not valid or has expired.')).toBeInTheDocument();
  });

  it('shows generic copy for a transient verify error', async () => {
    const user = userEvent.setup();
    auth.verifyOtp.mockResolvedValueOnce({ error: { message: 'boom', status: 500, code: 'unexpected_failure' } });
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await enterCode(user);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText(/not valid or has expired/i)).not.toBeInTheDocument();
  });

  it('shows generic copy when delete fails with a non-user error', async () => {
    const user = userEvent.setup();
    deleteMe.mockRejectedValue(new ApiError('internal', 'Request failed (500).', 500));
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await enterCode(user);
    await user.click(await screen.findByRole('button', { name: /permanently delete/i }));

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText('Request failed (500).')).not.toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('can send a new code', async () => {
    const user = userEvent.setup();
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await user.click(screen.getByRole('button', { name: /send a new code/i }));

    expect(await screen.findByText('We sent a new code.')).toBeInTheDocument();
    expect(auth.signInWithOtp).toHaveBeenCalledTimes(2);
  });

  it('shows the rate-limit copy when resending is throttled', async () => {
    const user = userEvent.setup();
    render(<DeleteAccountFlow />);
    await sendCode(user);
    auth.signInWithOtp.mockResolvedValue({ error: { message: 'rate limit', status: 429, code: 'over_email_send_rate_limit' } });
    await user.click(screen.getByRole('button', { name: /send a new code/i }));

    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
  });

  it('goes back to the email step with a different email', async () => {
    const user = userEvent.setup();
    render(<DeleteAccountFlow />);
    await sendCode(user);
    await user.click(screen.getByRole('button', { name: /use a different email/i }));

    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/code/i)).not.toBeInTheDocument();
  });
});
