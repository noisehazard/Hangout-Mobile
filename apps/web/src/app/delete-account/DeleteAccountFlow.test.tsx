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
      error: { message: 'Signups not allowed for otp', status: 422 },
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
});
