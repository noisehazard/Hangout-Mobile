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

vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ auth }) }));
vi.mock('@/lib/api', () => ({ api: { getMe: () => getMe() } }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));

import { BottomTabs } from './BottomTabs';
import { SessionProvider } from './SessionProvider';

const session = { access_token: 't', user: { id: 'u1', is_anonymous: false } };

beforeEach(() => {
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  auth.signOut.mockResolvedValue({ error: null });
  getMe.mockResolvedValue({ id: 'u1', handle: 'dax', verified: true, isAdmin: false, avatarUrl: null, isAnonymous: false });
});

function renderTabs() {
  render(
    <SessionProvider>
      <BottomTabs />
    </SessionProvider>,
  );
}

describe('BottomTabs Friends tab', () => {
  it('links to /friends; signed out it opens the sign-in dialog', async () => {
    const user = userEvent.setup();
    renderTabs();
    const link = screen.getByRole('link', { name: 'Friends' });
    expect(link).toHaveAttribute('href', '/friends');
    await user.click(link);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});

describe('BottomTabs You tab', () => {
  it('opens the sign-in dialog when signed out', async () => {
    const user = userEvent.setup();
    renderTabs();
    await user.click(screen.getByRole('button', { name: 'You' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('shows the handle and Sign out when signed in, and Sign out calls signOut', async () => {
    auth.getSession.mockResolvedValue({ data: { session } });
    const user = userEvent.setup();
    renderTabs();
    await vi.waitFor(() => expect(getMe).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'You' }));
    expect(await screen.findByText('@dax')).toBeInTheDocument();
    expect(screen.getByText(/profile — coming soon/i)).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: /sign out/i }));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });
});
