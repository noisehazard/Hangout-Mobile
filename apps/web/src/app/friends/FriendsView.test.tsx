import { ApiError, type Friend } from '@hangout/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, gate } = vi.hoisted(() => ({
  api: {
    friends: vi.fn(),
    friendRequests: vi.fn(),
    invites: vi.fn(),
    sendFriendRequest: vi.fn(),
    acceptFriendRequest: vi.fn(),
    declineFriendRequest: vi.fn(),
    removeFriend: vi.fn(),
    setCloseFriend: vi.fn(),
    acceptInvite: vi.fn(),
    declineInvite: vi.fn(),
  },
  gate: vi.fn(),
}));
let sessionState: { session: unknown; me: unknown; loading: boolean; signOut: () => Promise<void> };

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => sessionState }));
vi.mock('@/components/useRequireAuth', () => ({ useRequireAuth: () => gate }));

import { FriendsView } from './FriendsView';

const friend = (over: Partial<Friend> & { id: string; handle: string | null }): Friend => ({
  avatarUrl: null,
  closeFriend: false,
  activeHangout: null,
  ...over,
});

const ana = friend({ id: 'f1', handle: 'ana', activeHangout: { id: 'h1', title: 'Board games' } });
const zed = friend({ id: 'f2', handle: 'zed', closeFriend: true });
const bob = friend({ id: 'f3', handle: 'bob' });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  gate.mockReset();
  sessionState = { session: { user: { id: 'me', is_anonymous: false } }, me: null, loading: false, signOut: vi.fn() };
  api.friends.mockResolvedValue({ friends: [zed, ana, bob] });
  api.friendRequests.mockResolvedValue({ requests: [] });
  api.invites.mockResolvedValue({ invites: [] });
});

describe('FriendsView', () => {
  it('signed out shows sign-in required', () => {
    sessionState = { session: null, me: null, loading: false, signOut: vi.fn() };
    render(<FriendsView />);
    expect(screen.getByText('Sign in to see your friends')).toBeInTheDocument();
    expect(api.friends).not.toHaveBeenCalled();
  });

  it('lists friends sorted, shows "at <title>" link', async () => {
    render(<FriendsView />);
    const list = await screen.findByRole('list', { name: 'Friends' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => within(r).getByText(/^@/).textContent)).toEqual(['@ana', '@bob', '@zed']);
    const link = screen.getByRole('link', { name: 'Board games' });
    expect(link).toHaveAttribute('href', '/e/h1');
    expect(link.closest('li')).toHaveTextContent('at Board games');
  });

  it('star calls setCloseFriend(id, true), shows the toast, sets aria-pressed', async () => {
    api.setCloseFriend.mockResolvedValue({});
    const user = userEvent.setup();
    render(<FriendsView />);
    await user.click(await screen.findByRole('button', { name: 'Add @bob to close friends' }));
    expect(api.setCloseFriend).toHaveBeenCalledWith('f3', true);
    const star = await screen.findByRole('button', { name: 'Remove @bob from close friends' });
    expect(star).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('@bob can now see your private parties.');
  });

  it('star failure rolls back and shows the error', async () => {
    api.setCloseFriend.mockRejectedValue(new ApiError('user_error', 'Not your friend any more', 400));
    const user = userEvent.setup();
    render(<FriendsView />);
    await user.click(await screen.findByRole('button', { name: 'Add @bob to close friends' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not your friend any more');
    expect(screen.getByRole('button', { name: 'Add @bob to close friends' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('a second tap while the star request is in flight does not call the API again', async () => {
    let finish: (v: unknown) => void = () => {};
    api.setCloseFriend.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<FriendsView />);
    await user.click(await screen.findByRole('button', { name: 'Add @bob to close friends' }));
    const busy = screen.getByRole('button', { name: 'Remove @bob from close friends' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    await user.click(busy);
    expect(api.setCloseFriend).toHaveBeenCalledTimes(1);
    finish({});
    expect(await screen.findByRole('button', { name: 'Remove @bob from close friends' })).toBeEnabled();
    expect(api.setCloseFriend).toHaveBeenCalledTimes(1);
  });

  it('the explainer shows above the list in the All view too', async () => {
    render(<FriendsView />);
    await screen.findByText('@ana');
    expect(
      screen.getByText(
        "Close friends can find your private parties on their map and join right away. Nobody is told they're on your list.",
      ),
    ).toBeInTheDocument();
  });

  it('a friend with no handle never reads "@null"', async () => {
    api.friends.mockResolvedValue({ friends: [friend({ id: 'f9', handle: null })] });
    api.setCloseFriend.mockResolvedValue({});
    const user = userEvent.setup();
    render(<FriendsView />);
    await user.click(await screen.findByRole('button', { name: 'Add friend to close friends' }));
    expect(await screen.findByRole('status')).toHaveTextContent('friend can now see your private parties.');
    expect(document.body.textContent).not.toContain('@null');
  });

  it('close friends filter shows only starred friends and the explainer', async () => {
    const user = userEvent.setup();
    render(<FriendsView />);
    await screen.findByText('@ana');
    await user.click(screen.getByRole('button', { name: 'Close friends' }));
    expect(screen.getByText('@zed')).toBeInTheDocument();
    expect(screen.queryByText('@ana')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Close friends can find your private parties on their map and join right away. Nobody is told they're on your list.",
      ),
    ).toBeInTheDocument();
  });

  it('close friends filter empty state', async () => {
    api.friends.mockResolvedValue({ friends: [ana] });
    const user = userEvent.setup();
    render(<FriendsView />);
    await screen.findByText('@ana');
    await user.click(screen.getByRole('button', { name: 'Close friends' }));
    expect(screen.getByText('Star friends to add them.')).toBeInTheDocument();
  });

  it('accepting a request calls acceptFriendRequest and moves them into the list', async () => {
    api.friendRequests.mockResolvedValue({
      requests: [{ id: 'r1', from: { id: 'u9', handle: 'carla', avatarUrl: null }, createdAt: '2030-01-01T00:00:00Z' }],
    });
    api.acceptFriendRequest.mockResolvedValue({});
    const user = userEvent.setup();
    render(<FriendsView />);
    const req = await screen.findByRole('list', { name: 'Friend requests' });
    await user.click(within(req).getByRole('button', { name: 'Accept' }));
    expect(api.acceptFriendRequest).toHaveBeenCalledWith('r1');
    expect(screen.queryByRole('list', { name: 'Friend requests' })).not.toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Friends' });
    expect(within(list).getByText('@carla')).toBeInTheDocument();
  });

  it('declining a request and an invite calls the API', async () => {
    api.friendRequests.mockResolvedValue({
      requests: [{ id: 'r1', from: { id: 'u9', handle: 'carla', avatarUrl: null }, createdAt: '2030-01-01T00:00:00Z' }],
    });
    api.invites.mockResolvedValue({
      invites: [{ id: 'i1', hangout: { id: 'h7', title: 'Picnic' }, fromHandle: 'ana', createdAt: '2030-01-01T00:00:00Z' }],
    });
    api.declineFriendRequest.mockResolvedValue({});
    api.declineInvite.mockResolvedValue({});
    const user = userEvent.setup();
    render(<FriendsView />);
    expect(await screen.findByRole('link', { name: 'Picnic' })).toHaveAttribute('href', '/e/h7');
    await user.click(within(screen.getByRole('list', { name: 'Friend requests' })).getByRole('button', { name: 'Decline' }));
    await user.click(within(screen.getByRole('list', { name: 'Invites' })).getByRole('button', { name: 'Decline' }));
    expect(api.declineFriendRequest).toHaveBeenCalledWith('r1');
    expect(api.declineInvite).toHaveBeenCalledWith('i1');
    expect(screen.queryByRole('link', { name: 'Picnic' })).not.toBeInTheDocument();
  });

  it('add form trims "@" and shows the server error text verbatim', async () => {
    api.sendFriendRequest.mockRejectedValueOnce(new ApiError('not_found', 'No one goes by that handle', 404));
    api.sendFriendRequest.mockResolvedValueOnce({});
    const user = userEvent.setup();
    render(<FriendsView />);
    await screen.findByText('@ana');
    const input = screen.getByRole('textbox', { name: 'Friend handle' });
    await user.type(input, ' @nobody ');
    await user.click(screen.getByRole('button', { name: 'Add friend' }));
    expect(api.sendFriendRequest).toHaveBeenCalledWith('nobody');
    expect(await screen.findByRole('alert')).toHaveTextContent('No one goes by that handle');
    await user.clear(input);
    await user.type(input, '@dora');
    await user.click(screen.getByRole('button', { name: 'Add friend' }));
    expect(api.sendFriendRequest).toHaveBeenLastCalledWith('dora');
    expect(await screen.findByText('Friend request sent to @dora.')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('remove asks to confirm, then removes', async () => {
    api.removeFriend.mockResolvedValue({});
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const user = userEvent.setup();
    render(<FriendsView />);
    const row = (await screen.findByText('@bob')).closest('li') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(confirm).toHaveBeenCalledWith('Remove @bob from your friends?');
    expect(api.removeFriend).not.toHaveBeenCalled();
    await user.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(api.removeFriend).toHaveBeenCalledWith('f3');
    expect(screen.queryByText('@bob')).not.toBeInTheDocument();
    confirm.mockRestore();
  });

  it('friend rows and request rows link to the profile', async () => {
    api.friendRequests.mockResolvedValue({
      requests: [{ id: 'r1', from: { id: 'u9', handle: 'carla', avatarUrl: null }, createdAt: '2030-01-01T00:00:00Z' }],
    });
    render(<FriendsView />);
    expect(await screen.findByRole('link', { name: '@ana' })).toHaveAttribute('href', '/user/f1');
    expect(screen.getByRole('link', { name: '@carla' })).toHaveAttribute('href', '/user/u9');
  });
});
