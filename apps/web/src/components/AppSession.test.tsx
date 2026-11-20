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
});
