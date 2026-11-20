import { render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  getSession: vi.fn(),
  signInAnonymously: vi.fn(),
};
vi.mock('@/lib/supabase/browser', () => ({ getBrowserSupabase: () => ({ auth }) }));

import { AppSession } from './AppSession';

beforeEach(() => {
  auth.signInAnonymously.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null });
});

describe('AppSession', () => {
  it('signs in anonymously exactly once when there is no session', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    render(
      <StrictMode>
        <AppSession>
          <p>inside</p>
        </AppSession>
      </StrictMode>,
    );

    expect(await screen.findByText('inside')).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('does not sign in when a session exists', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { access_token: 't' } } });
    render(
      <AppSession>
        <p>inside</p>
      </AppSession>,
    );

    expect(await screen.findByText('inside')).toBeInTheDocument();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('shows an error instead of the children when anonymous sign-in fails', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    auth.signInAnonymously.mockResolvedValue({ data: { session: null }, error: { message: 'disabled' } });
    render(
      <AppSession>
        <p>inside</p>
      </AppSession>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not start a session/i);
    expect(screen.queryByText('inside')).not.toBeInTheDocument();
  });

  it('shows an error when the session lookup throws', async () => {
    auth.getSession.mockRejectedValue(new Error('network'));
    render(
      <AppSession>
        <p>inside</p>
      </AppSession>,
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
