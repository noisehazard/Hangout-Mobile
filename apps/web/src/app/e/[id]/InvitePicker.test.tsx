import type { Friend } from '@hangout/shared';
import { ApiError } from '@hangout/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api } = vi.hoisted(() => ({ api: { friends: vi.fn(), inviteFriend: vi.fn() } }));
vi.mock('@/lib/api', () => ({ api }));

import { InvitePicker } from './InvitePicker';

const EVENT = '11111111-1111-4111-8111-111111111111';
const friend = (id: string, handle: string): Friend => ({
  id,
  handle,
  avatarUrl: null,
  closeFriend: false,
  activeHangout: null,
});
const ANA = friend('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'ana');
const BOB = friend('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'bob');

beforeEach(() => {
  api.friends.mockReset();
  api.inviteFriend.mockReset();
});

describe('InvitePicker', () => {
  it('invites a friend and marks the row Invited', async () => {
    const user = userEvent.setup();
    api.friends.mockResolvedValue({ friends: [ANA, BOB] });
    api.inviteFriend.mockResolvedValue(undefined);
    render(<InvitePicker eventId={EVENT} onClose={vi.fn()} />);

    const row = (await screen.findByText('@ana')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Invite' }));
    expect(api.inviteFriend).toHaveBeenCalledWith(EVENT, ANA.id);
    expect(await within(row).findByText('Invited')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Invite' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Invite' })).toHaveLength(1);
  });

  it('shows the API error verbatim', async () => {
    const user = userEvent.setup();
    api.friends.mockResolvedValue({ friends: [ANA] });
    api.inviteFriend.mockRejectedValue(
      new ApiError('user_error', 'Only the host can invite people to a private hangout', 400),
    );
    render(<InvitePicker eventId={EVENT} onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Invite' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Only the host can invite people to a private hangout');
    expect(alert.closest('li')).toHaveTextContent('@ana');
    expect(screen.getByRole('button', { name: 'Invite' })).toBeEnabled();
  });

  it('closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    api.friends.mockResolvedValue({ friends: [] });
    render(<InvitePicker eventId={EVENT} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('moves focus in, closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    api.friends.mockResolvedValue({ friends: [ANA] });
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          {open && <InvitePicker eventId={EVENT} onClose={() => setOpen(false)} />}
        </>
      );
    }
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    await screen.findByRole('button', { name: 'Invite' });
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });
});
