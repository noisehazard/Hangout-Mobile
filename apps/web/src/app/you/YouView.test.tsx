import { ApiError } from '@hangout/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, avatar } = vi.hoisted(() => ({
  api: {
    updateMe: vi.fn(),
    myEvents: vi.fn(),
    blocked: vi.fn(),
    unblock: vi.fn(),
  },
  avatar: { uploadAvatar: vi.fn(), removeAvatar: vi.fn() },
}));
let sessionState: Record<string, unknown>;
const setMe = vi.fn();
const signOut = vi.fn();

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/lib/avatar-upload', () => avatar);
vi.mock('@/components/SessionProvider', () => ({
  useSession: () => sessionState,
}));
vi.mock('@/components/useRequireAuth', () => ({
  useRequireAuth: () => vi.fn(),
}));

import { YouView } from './YouView';

const me = {
  id: 'u1',
  handle: 'dax',
  verified: false,
  isAdmin: false,
  avatarUrl: null,
  isAnonymous: false,
  bio: 'Old bio',
};

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(avatar), setMe, signOut]) fn.mockReset();
  sessionState = {
    session: { user: { id: 'u1', is_anonymous: false } },
    me,
    loading: false,
    signOut,
    setMe,
  };
  api.myEvents.mockResolvedValue({
    events: [{ id: 'e1', title: 'Board games', startsAt: '2026-12-01T18:00:00Z' }],
    truncated: false,
  });
  api.blocked.mockResolvedValue({
    blocked: [{ id: 'b1', handle: 'badguy', avatarUrl: null }],
  });
});

describe('YouView', () => {
  it('signed out shows sign-in required and calls nothing', () => {
    sessionState = { session: null, me: null, loading: false, signOut, setMe };
    render(<YouView />);
    expect(screen.getByText('Sign in to see your profile')).toBeInTheDocument();
    expect(api.myEvents).not.toHaveBeenCalled();
    expect(api.blocked).not.toHaveBeenCalled();
  });

  it('saves the handle and shows Saved', async () => {
    api.updateMe.mockResolvedValue({ ...me, handle: 'newdax' });
    const user = userEvent.setup();
    render(<YouView />);
    const input = screen.getByLabelText('Handle');
    await user.clear(input);
    await user.type(input, 'newdax');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.updateMe).toHaveBeenCalledWith({ handle: 'newdax' });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(setMe).toHaveBeenCalledWith({ ...me, handle: 'newdax' });
  });

  it('saves the bio, shows a character count, and allows 160 characters', async () => {
    api.updateMe.mockResolvedValue({ ...me, bio: 'Board games and long walks.' });
    const user = userEvent.setup();
    render(<YouView />);
    const bio = screen.getByLabelText('Bio');
    expect(bio).toHaveValue('Old bio');
    expect(bio).toHaveAttribute('maxLength', '160');
    expect(screen.getByRole('button', { name: 'Save bio' })).toBeDisabled();
    await user.clear(bio);
    await user.type(bio, 'Board games and long walks.');
    expect(screen.getByText('27/160')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save bio' }));
    expect(api.updateMe).toHaveBeenCalledWith({ bio: 'Board games and long walks.' });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(setMe).toHaveBeenCalledWith({ ...me, bio: 'Board games and long walks.' });
  });

  it('an emptied bio is saved as null', async () => {
    api.updateMe.mockResolvedValue({ ...me, bio: null });
    const user = userEvent.setup();
    render(<YouView />);
    await user.clear(screen.getByLabelText('Bio'));
    await user.click(screen.getByRole('button', { name: 'Save bio' }));
    expect(api.updateMe).toHaveBeenCalledWith({ bio: null });
  });

  it('handle field allows 20 characters and Save is off until the handle changes', async () => {
    const user = userEvent.setup();
    render(<YouView />);
    const input = screen.getByLabelText('Handle');
    expect(input).toHaveAttribute('maxLength', '20');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(input, 'x');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.type(input, '{Backspace}');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('does not setMe after the page unmounted', async () => {
    let resolve!: (v: unknown) => void;
    api.updateMe.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    const { unmount } = render(<YouView />);
    const input = screen.getByLabelText('Handle');
    await user.clear(input);
    await user.type(input, 'newdax');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    unmount();
    resolve({ ...me, handle: 'newdax' });
    await new Promise((r) => setTimeout(r, 0));
    expect(setMe).not.toHaveBeenCalled();
  });

  it('a taken handle shows the server text and keeps the typed value', async () => {
    api.updateMe.mockRejectedValue(new ApiError('user_error', 'That handle is taken', 400));
    const user = userEvent.setup();
    render(<YouView />);
    const input = screen.getByLabelText('Handle');
    await user.clear(input);
    await user.type(input, 'taken');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That handle is taken')).toBeInTheDocument();
    expect(input).toHaveValue('taken');
  });

  it('uploads an avatar then saves it with updateMe', async () => {
    avatar.uploadAvatar.mockResolvedValue('http://s/avatars/u1/avatar.jpg?v=1');
    api.updateMe.mockResolvedValue({
      ...me,
      avatarUrl: 'http://s/avatars/u1/avatar.jpg?v=1',
    });
    const user = userEvent.setup();
    render(<YouView />);
    const file = new File(['x'], 'me.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Upload a photo'), file);
    await vi.waitFor(() =>
      expect(api.updateMe).toHaveBeenCalledWith({
        avatarUrl: 'http://s/avatars/u1/avatar.jpg?v=1',
      }),
    );
    expect(avatar.uploadAvatar).toHaveBeenCalledWith(file, 'u1');
  });

  it('removes the avatar with updateMe({avatarUrl:null})', async () => {
    sessionState.me = {
      ...me,
      avatarUrl: 'http://s/avatars/u1/avatar.jpg?v=1',
    };
    api.updateMe.mockResolvedValue(me);
    avatar.removeAvatar.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<YouView />);
    await user.click(screen.getByRole('button', { name: 'Remove photo' }));
    await vi.waitFor(() => expect(api.updateMe).toHaveBeenCalledWith({ avatarUrl: null }));
  });

  it('lists your hangouts linking to /e/<id>', async () => {
    render(<YouView />);
    expect(await screen.findByRole('link', { name: /Board games/ })).toHaveAttribute('href', '/e/e1');
  });

  it('Unblock calls unblock and removes the row', async () => {
    api.unblock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<YouView />);
    const list = await screen.findByRole('list', { name: 'Blocked users' });
    await user.click(within(list).getByRole('button', { name: 'Unblock @badguy' }));
    expect(api.unblock).toHaveBeenCalledWith('b1');
    await vi.waitFor(() => expect(screen.queryByText('@badguy')).not.toBeInTheDocument());
  });

  it('has the notifications note and the legal, help and delete links', () => {
    render(<YouView />);
    expect(screen.getByText('Push notifications are on the phone app for now.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Delete account' })).toHaveAttribute('href', '/delete-account');
    const href = screen.getByRole('link', { name: 'Help & feedback' }).getAttribute('href') ?? '';
    expect(href).toMatch(/^mailto:[^?]+\?subject=Hangout%20feedback&body=/);
    expect(decodeURIComponent(href.split('body=')[1] ?? '')).toBe('\n\n---\nHandle: @dax');
  });

  it('Sign out calls signOut', async () => {
    const user = userEvent.setup();
    render(<YouView />);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalled();
  });

  it('shows the Admin link only to admins', async () => {
    const { unmount } = render(<YouView />);
    expect(screen.queryByRole('link', { name: 'Admin' })).toBeNull();
    unmount();
    sessionState = { ...sessionState, me: { ...me, isAdmin: true } };
    render(<YouView />);
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
  });
});
