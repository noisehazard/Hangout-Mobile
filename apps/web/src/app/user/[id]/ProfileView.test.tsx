import { ApiError, type PublicProfile } from '@hangout/shared';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, gate } = vi.hoisted(() => ({
  api: {
    getProfile: vi.fn(),
    sendFriendRequest: vi.fn(),
    acceptFriendRequest: vi.fn(),
    declineFriendRequest: vi.fn(),
    removeFriend: vi.fn(),
    block: vi.fn(),
    unblock: vi.fn(),
    report: vi.fn(),
  },
  gate: vi.fn(),
}));
let sessionState: { session: unknown; me: unknown; loading: boolean; signOut: () => Promise<void> };

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => sessionState }));
vi.mock('@/components/useRequireAuth', () => ({ useRequireAuth: () => gate }));

import { ProfileView } from './ProfileView';

const ID = '44444444-4444-4444-8444-444444444444';
const profile = (over: Partial<PublicProfile> = {}): PublicProfile => ({
  id: ID,
  handle: 'ana',
  avatarUrl: null,
  verified: true,
  memberSince: '2026-03-15T10:00:00.000Z',
  mutualFriends: 2,
  relationship: 'none',
  requestId: null,
  bio: null,
  hangouts: [],
  ...over,
});

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  gate.mockReset();
  sessionState = { session: { user: { id: 'me', is_anonymous: false } }, me: null, loading: false, signOut: vi.fn() };
  api.getProfile.mockResolvedValue(profile());
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('ProfileView', () => {
  it('shows the bio, or says there is none yet', async () => {
    api.getProfile.mockResolvedValue(profile({ bio: 'Board games and long walks.' }));
    const { unmount } = render(<ProfileView id={ID} />);
    expect(await screen.findByText('Board games and long walks.')).toBeInTheDocument();
    unmount();

    api.getProfile.mockResolvedValue(profile({ bio: null }));
    render(<ProfileView id={ID} />);
    expect(await screen.findByText("@ana hasn't written a bio yet.")).toBeInTheDocument();
  });

  it('lists the hangouts they host, each linking to its page, or says there are none', async () => {
    const HID = '55555555-5555-4555-8555-555555555555';
    api.getProfile.mockResolvedValue(
      profile({
        hangouts: [
          { id: HID, title: 'Chess in the park', vibe: 'games', startsAt: '2099-12-07T15:00:00.000Z', endsAt: '2099-12-07T17:00:00.000Z', goingCount: 3 },
        ],
      }),
    );
    const { unmount } = render(<ProfileView id={ID} />);
    expect(await screen.findByRole('heading', { name: 'Hosting' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Chess in the park/ })).toHaveAttribute('href', `/e/${HID}`);
    expect(screen.getByText(/3 going/)).toBeInTheDocument();
    unmount();

    api.getProfile.mockResolvedValue(profile({ hangouts: [] }));
    render(<ProfileView id={ID} />);
    expect(await screen.findByText('No upcoming hangouts.')).toBeInTheDocument();
  });

  it('your own empty profile points you to the You page to add a bio', async () => {
    api.getProfile.mockResolvedValue(profile({ relationship: 'self', bio: null }));
    render(<ProfileView id={ID} />);
    expect(await screen.findByText(/Add a bio on your/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'You page' })).toHaveAttribute('href', '/you');
  });

  it('a blocked profile shows no bio or hangouts section', async () => {
    api.getProfile.mockResolvedValue(profile({ relationship: 'i_blocked', bio: null, hangouts: [] }));
    render(<ProfileView id={ID} />);
    await screen.findByRole('button', { name: 'Unblock' });
    expect(screen.queryByText(/bio yet/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Hosting' })).not.toBeInTheDocument();
  });

  it('signed out shows sign-in required and does not load', () => {
    sessionState = { session: null, me: null, loading: false, signOut: vi.fn() };
    render(<ProfileView id={ID} />);
    expect(screen.getByText('Sign in to see this profile')).toBeInTheDocument();
    expect(api.getProfile).not.toHaveBeenCalled();
  });

  it('shows handle, member since and mutual friends', async () => {
    render(<ProfileView id={ID} />);
    expect(await screen.findByRole('heading', { name: /@ana/ })).toBeInTheDocument();
    expect(screen.getByText('Member since March 2026')).toBeInTheDocument();
    expect(screen.getByText('2 mutual friends')).toBeInTheDocument();
    expect(screen.getByLabelText('Verified')).toBeInTheDocument();
  });

  it('404 shows not available, with no handle', async () => {
    api.getProfile.mockRejectedValue(new ApiError('not_found', "This profile isn't available.", 404));
    render(<ProfileView id={ID} />);
    expect(await screen.findByText("This profile isn't available.")).toBeInTheDocument();
    expect(screen.queryByText('@ana')).toBeNull();
  });

  it('none: Add friend sends a request by handle and refreshes', async () => {
    const user = userEvent.setup();
    api.sendFriendRequest.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    const add = await screen.findByRole('button', { name: 'Add friend' });
    api.getProfile.mockResolvedValue(profile({ relationship: 'outgoing' }));
    await user.click(add);
    expect(api.sendFriendRequest).toHaveBeenCalledWith('ana');
    expect(await screen.findByRole('button', { name: 'Requested' })).toBeEnabled();
  });

  it('outgoing: Requested withdraws the request and refreshes', async () => {
    const user = userEvent.setup();
    api.getProfile.mockResolvedValue(profile({ relationship: 'outgoing' }));
    api.removeFriend.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    const requested = await screen.findByRole('button', { name: 'Requested' });
    api.getProfile.mockResolvedValue(profile({ relationship: 'none' }));
    await user.click(requested);
    expect(api.removeFriend).toHaveBeenCalledWith(ID);
    expect(await screen.findByRole('button', { name: 'Add friend' })).toBeInTheDocument();
  });

  it('incoming: Accept uses the request id and refreshes', async () => {
    const user = userEvent.setup();
    api.getProfile.mockResolvedValue(profile({ relationship: 'incoming', requestId: 'r1' }));
    api.acceptFriendRequest.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    const accept = await screen.findByRole('button', { name: 'Accept' });
    api.getProfile.mockResolvedValue(profile({ relationship: 'friends' }));
    await user.click(accept);
    expect(api.acceptFriendRequest).toHaveBeenCalledWith('r1');
    expect(await screen.findByText('Friends ✓')).toBeInTheDocument();
  });

  it('incoming: Decline uses the request id', async () => {
    const user = userEvent.setup();
    api.getProfile.mockResolvedValue(profile({ relationship: 'incoming', requestId: 'r1' }));
    api.declineFriendRequest.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(api.declineFriendRequest).toHaveBeenCalledWith('r1');
  });

  it('friends: Friends ✓ and Remove friend after confirm', async () => {
    const user = userEvent.setup();
    api.getProfile.mockResolvedValue(profile({ relationship: 'friends' }));
    api.removeFriend.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    expect(await screen.findByText('Friends ✓')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove friend' }));
    expect(window.confirm).toHaveBeenCalledWith('Remove @ana from your friends?');
    expect(api.removeFriend).toHaveBeenCalledWith(ID);
  });

  it('self: Edit your profile links to /you, no menu', async () => {
    api.getProfile.mockResolvedValue(profile({ relationship: 'self' }));
    render(<ProfileView id={ID} />);
    expect(await screen.findByRole('link', { name: 'Edit your profile' })).toHaveAttribute('href', '/you');
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('i_blocked shows only handle and Unblock', async () => {
    const user = userEvent.setup();
    api.getProfile.mockResolvedValue(
      profile({ relationship: 'i_blocked', avatarUrl: null, verified: false, memberSince: null, mutualFriends: 0 }),
    );
    api.unblock.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    expect(await screen.findByRole('heading', { name: /@ana/ })).toBeInTheDocument();
    expect(screen.queryByText(/Member since/)).toBeNull();
    expect(screen.queryByText(/mutual friend/)).toBeNull();
    expect(screen.queryByLabelText('Verified')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Unblock' }));
    expect(api.unblock).toHaveBeenCalledWith(ID);
  });

  it('uses the word friend when the handle is null', async () => {
    api.getProfile.mockResolvedValue(profile({ handle: null, relationship: 'friends' }));
    render(<ProfileView id={ID} />);
    expect(await screen.findByRole('heading', { name: /^friend/ })).toBeInTheDocument();
  });

  it('report: pick a reason sends it and shows the toast', async () => {
    const user = userEvent.setup();
    api.report.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Report user' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Spam or scam' }));
    expect(api.report).toHaveBeenCalledWith({ targetType: 'user', targetId: ID, reason: 'Spam or scam' });
    expect(await screen.findByText('Thanks — our team will take a look.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('report dialog closes on Escape without reporting', async () => {
    const user = userEvent.setup();
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Report user' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.report).not.toHaveBeenCalled();
  });

  it('block: confirm then block() and the profile refreshes', async () => {
    const user = userEvent.setup();
    api.block.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    api.getProfile.mockResolvedValue(
      profile({ relationship: 'i_blocked', verified: false, memberSince: null, mutualFriends: 0 }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Block user' }));
    expect(window.confirm).toHaveBeenCalledWith("Block @ana? You won't see each other anymore.");
    expect(api.block).toHaveBeenCalledWith(ID);
    expect(await screen.findByRole('button', { name: 'Unblock' })).toBeInTheDocument();
  });

  it('block declined does nothing', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Block user' }));
    expect(api.block).not.toHaveBeenCalled();
  });

  it('shows the API message when an action fails', async () => {
    const user = userEvent.setup();
    api.sendFriendRequest.mockRejectedValue(new ApiError('bad_request', 'Too many requests.', 400));
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'Add friend' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.');
  });

  it('menu: opens with the first item focused, arrows move, Escape returns focus to the button', async () => {
    const user = userEvent.setup();
    render(<ProfileView id={ID} />);
    const more = await screen.findByRole('button', { name: 'More actions' });
    await user.click(more);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    const [report, block] = screen.getAllByRole('menuitem');
    expect(report).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(block).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(report).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(block).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(more).toHaveFocus();
  });

  it('menu: an outside click closes it', async () => {
    const user = userEvent.setup();
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('report dialog: focus moves in, Tab stays inside, and closing returns focus to the menu button', async () => {
    const user = userEvent.setup();
    render(<ProfileView id={ID} />);
    const more = await screen.findByRole('button', { name: 'More actions' });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Report user' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await user.keyboard('{Escape}');
    expect(more).toHaveFocus();
  });

  it('report dialog: focus returns to the menu button after a report is sent', async () => {
    const user = userEvent.setup();
    api.report.mockResolvedValue(undefined);
    render(<ProfileView id={ID} />);
    const more = await screen.findByRole('button', { name: 'More actions' });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Report user' }));
    await user.click(screen.getByRole('button', { name: 'Safety concern' }));
    await waitFor(() => expect(more).toHaveFocus());
  });

  it('report: a second submit while one is in flight is ignored', async () => {
    const user = userEvent.setup();
    let resolve!: () => void;
    api.report.mockReturnValue(new Promise<void>((r) => (resolve = r)));
    render(<ProfileView id={ID} />);
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Report user' }));
    const spam = screen.getByRole('button', { name: 'Spam or scam' });
    // Both clicks land before React re-renders the buttons as disabled.
    act(() => {
      spam.click();
      spam.click();
    });
    expect(api.report).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });
});
