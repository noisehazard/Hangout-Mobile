import { ApiError, type EventDetail, type PublicEventDetail } from '@hangout/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, gate, push } = vi.hoisted(() => ({
  api: {
    getPublicEvent: vi.fn(),
    getEvent: vi.fn(),
    join: vi.fn(),
    leave: vi.fn(),
    enableLink: vi.fn(),
    disableLink: vi.fn(),
    deleteEvent: vi.fn(),
    duplicateEvent: vi.fn(),
    messages: vi.fn(),
    sendMessage: vi.fn(),
    friends: vi.fn(),
    inviteFriend: vi.fn(),
  },
  gate: vi.fn(),
  push: vi.fn(),
}));
let sessionState: { session: unknown; me: unknown; loading: boolean; signOut: () => Promise<void> };

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/lib/realtime', () => ({ subscribeToMessages: () => () => undefined }));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => sessionState }));
vi.mock('@/components/useRequireAuth', () => ({ useRequireAuth: () => gate }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: push, refresh: vi.fn() }) }));
vi.mock('next/dynamic', () => ({
  default: () =>
    function MapStub(p: { approximate: boolean }) {
      return <div data-testid="map" data-approximate={String(p.approximate)} />;
    },
}));

import { HangoutView } from './HangoutView';

const ID = '11111111-1111-4111-8111-111111111111';
const HOST = '22222222-2222-4222-8222-222222222222';
const ME = '33333333-3333-4333-8333-333333333333';

const pub: PublicEventDetail = {
  id: ID,
  title: 'Board games night',
  vibe: 'Chill',
  photoUrl: null,
  latitude: 47.0105,
  longitude: 28.8638,
  startsAt: '2030-01-01T17:00:00.000Z',
  endsAt: '2030-01-01T20:00:00.000Z',
  goingCount: 5,
  business: null,
  source: null,
  description: 'Bring a game',
  visibility: 'public',
};

const full = (over: Partial<EventDetail> = {}): EventDetail => ({
  ...pub,
  host: { id: HOST, handle: 'maria', avatarUrl: null },
  approximate: false,
  friendsGoing: 1,
  locationName: 'Parcul Valea Morilor',
  attendees: [
    { id: HOST, handle: 'maria', avatarUrl: null },
    { id: ME, handle: 'ion', avatarUrl: null },
  ],
  isHost: false,
  isGoing: false,
  linkToken: null,
  precision: 'exact',
  ...over,
});

const signedOut = () => (sessionState = { session: null, me: null, loading: false, signOut: vi.fn() });
const signedInAs = (id: string) =>
  (sessionState = { session: { user: { id, is_anonymous: false } }, me: null, loading: false, signOut: vi.fn() });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.messages.mockResolvedValue({ messages: [] });
  api.friends.mockResolvedValue({ friends: [] });
  gate.mockReset();
  push.mockReset();
  signedOut();
});

describe('HangoutView signed out', () => {
  it('shows the public details and no people', () => {
    const { container } = render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(screen.getByRole('heading', { name: 'Board games night' })).toBeInTheDocument();
    expect(screen.getByText('Bring a game')).toBeInTheDocument();
    expect(screen.getByText(/5 going/)).toBeInTheDocument();
    expect(screen.getByText("Host, who's going and the chat show after you sign in")).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-approximate', 'true');
    expect(container.textContent).not.toMatch(/@|maria|Hosted by/i);
    expect(screen.queryByRole('region', { name: "Who's going" })).toBeNull();
    expect(container.querySelector('[data-slot="chat"]')).toBeNull();
    expect(api.getEvent).not.toHaveBeenCalled();
  });

  it('shows the typeset flyer in the hero when there is no photo', () => {
    const { container } = render(
      <HangoutView id={ID} k={undefined} initial={{ ...pub, startsAt: '2026-12-12T17:30:00Z', endsAt: '2026-12-12T20:00:00Z' }} />,
    );
    const hero = container.querySelector('.hangout-hero') as HTMLElement;
    expect(within(hero).getByText('Sat')).toBeInTheDocument();
    expect(within(hero).getByText('19:30')).toBeInTheDocument();
  });

  it('tags an imported hangout and links to the original listing in a new tab', () => {
    render(
      <HangoutView
        id={ID}
        k={undefined}
        initial={{ ...pub, source: { name: 'afisha.md', url: 'https://afisha.md/ro/events/1', imageUrl: null } }}
      />,
    );
    expect(screen.getByTestId('source-tag')).toHaveTextContent('From afisha.md');
    const link = screen.getByRole('link', { name: /original listing/ });
    expect(link).toHaveAttribute('href', 'https://afisha.md/ro/events/1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows the tag without a link when the source has none', () => {
    render(<HangoutView id={ID} k={undefined} initial={{ ...pub, source: { name: 'Luma', url: null, imageUrl: null } }} />);
    expect(screen.getByTestId('source-tag')).toHaveTextContent('From Luma');
    expect(screen.queryByRole('link', { name: /original listing/ })).toBeNull();
  });

  it('"Sign in to join" goes through useRequireAuth, joins with the token, then loads the signed-in view', async () => {
    const user = userEvent.setup();
    api.join.mockResolvedValue(undefined);
    api.getEvent.mockResolvedValue(full({ isGoing: true }));
    render(<HangoutView id={ID} k="tok" initial={pub} />);

    await user.click(screen.getByRole('button', { name: 'Sign in to join' }));
    expect(gate).toHaveBeenCalledTimes(1);
    expect(api.join).not.toHaveBeenCalled(); // the gate decides when it runs

    await gate.mock.calls[0][0]();
    expect(api.join).toHaveBeenCalledWith(ID, 'tok');
    expect(within(await screen.findByRole('group', { name: 'Host' })).getByText('@maria')).toBeInTheDocument();
    expect(api.getEvent).toHaveBeenCalledWith(ID, 'tok');
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument();
  });

  it('shows a join error from the public view verbatim', async () => {
    const user = userEvent.setup();
    api.join.mockRejectedValue(new ApiError('user_error', 'This hangout is full.', 400));
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    await user.click(screen.getByRole('button', { name: 'Sign in to join' }));
    await gate.mock.calls[0][0]();
    expect(await screen.findByRole('alert')).toHaveTextContent('This hangout is full.');
  });

  it('keeps a public-view join error and pending state when sign-in swaps in the signed-in view first', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<HangoutView id={ID} k="tok" initial={pub} />);
    await user.click(screen.getByRole('button', { name: 'Sign in to join' }));

    // The real flow: the sign-in lands (session flips, getEvent loads) before the queued join runs.
    signedInAs(ME);
    api.getEvent.mockResolvedValue(full());
    rerender(<HangoutView id={ID} k="tok" initial={pub} />);
    await screen.findByRole('group', { name: 'Host' });

    let reject!: (e: unknown) => void;
    api.join.mockReturnValue(new Promise((_, r) => (reject = r)));
    const action = gate.mock.calls[0][0]();
    const pending = await screen.findByRole('button', { name: 'Joining…' });
    expect(pending).toBeDisabled();
    expect(screen.queryByRole('button', { name: "I'm in!" })).toBeNull(); // no second join while it runs

    reject(new ApiError('user_error', 'Your account is suspended', 400));
    await action;
    expect(await screen.findByRole('alert')).toHaveTextContent('Your account is suspended');
    expect(screen.getByRole('button', { name: "I'm in!" })).toBeEnabled();
    expect(api.join).toHaveBeenCalledTimes(1);
  });

  it('shows a neutral label instead of "Sign in to join" while a signed-in view loads', () => {
    signedInAs(ME);
    api.getEvent.mockReturnValue(new Promise(() => {}));
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(screen.queryByRole('button', { name: 'Sign in to join' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Loading…' })).toBeDisabled();
  });

  it('says the hangout is private or gone when the server found nothing', () => {
    render(<HangoutView id={ID} k={undefined} initial={null} />);
    expect(screen.getByText('This hangout is private or no longer exists')).toBeInTheDocument();
  });

  it('loads in the browser when the server render timed out, and offers a retry if that fails too', async () => {
    const user = userEvent.setup();
    api.getPublicEvent.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<HangoutView id={ID} k="tok" initial="unavailable" />);
    expect(screen.getByLabelText('Loading hangout')).toBeInTheDocument();
    expect(await screen.findByText("Couldn't load this hangout. Try again.")).toBeInTheDocument();
    expect(api.getPublicEvent).toHaveBeenCalledWith(ID, 'tok');

    api.getPublicEvent.mockResolvedValueOnce(pub);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Board games night' })).toBeInTheDocument();
  });
});

describe('HangoutView signed in', () => {
  it('replaces the public view with host, who is going and the chat', async () => {
    signedInAs(ME);
    api.getEvent.mockResolvedValue(full({ approximate: true }));
    const { container } = render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(within(await screen.findByRole('group', { name: 'Host' })).getByText('@maria')).toBeInTheDocument();
    const going = screen.getByRole('region', { name: "Who's going" });
    expect(within(going).getByText('@ion')).toBeInTheDocument();
    expect(screen.getByText(/Parcul Valea Morilor/)).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-approximate', 'true');
    expect(container.querySelector('[data-slot="chat"]')).not.toBeNull();
    expect(screen.queryByText(/show after you sign in/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  });

  it('links the host and attendees to their profiles', async () => {
    signedInAs(ME);
    api.getEvent.mockResolvedValue(full());
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    const host = await screen.findByRole('group', { name: 'Host' });
    expect(within(host).getByRole('link', { name: /@maria/ })).toHaveAttribute('href', `/user/${HOST}`);
    const going = screen.getByRole('region', { name: "Who's going" });
    expect(within(going).getByRole('link', { name: '@ion' })).toHaveAttribute('href', `/user/${ME}`);
  });

  it('the public view has no profile links', () => {
    signedOut();
    const { container } = render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(container.querySelector('a[href^="/user/"]')).toBeNull();
  });

  it('opens a hangout the public API hides (friends-only) once signed in', async () => {
    signedInAs(ME);
    api.getEvent.mockResolvedValue(full({ visibility: 'friends' }));
    render(<HangoutView id={ID} k={undefined} initial={null} />);
    expect(await screen.findByRole('heading', { name: 'Board games night' })).toBeInTheDocument();
  });

  it('says private or gone when the signed-in API says 404', async () => {
    signedInAs(ME);
    api.getEvent.mockRejectedValue(
      new ApiError('not_found', 'This hangout is private or no longer exists', 404),
    );
    render(<HangoutView id={ID} k={undefined} initial={null} />);
    expect(await screen.findByText('This hangout is private or no longer exists')).toBeInTheDocument();
  });

  it('shows a signed-in load refusal other than 404 verbatim', async () => {
    signedInAs(ME);
    api.getEvent.mockRejectedValue(new ApiError('forbidden', 'You were removed from this hangout.', 403));
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(await screen.findByText('You were removed from this hangout.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it("says it couldn't load when the signed-in load fails on the server", async () => {
    signedInAs(ME);
    api.getEvent.mockRejectedValue(new ApiError('internal', 'Request failed (503).', 503));
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(await screen.findByText("Couldn't load this hangout. Try again.")).toBeInTheDocument();
  });

  it('names a verified business host in the signed-in view too', async () => {
    signedInAs(ME);
    api.getEvent.mockResolvedValue(full({ business: { name: 'Vinăria X', verified: true } }));
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(await screen.findByText(/Verified business.*Vinăria X/)).toBeInTheDocument();
  });

  it('shows a join error verbatim', async () => {
    const user = userEvent.setup();
    signedInAs(ME);
    api.getEvent.mockResolvedValue(full());
    api.join.mockRejectedValue(new ApiError('user_error', 'Your account is suspended.', 400));
    render(<HangoutView id={ID} k="tok" initial={pub} />);
    await user.click(await screen.findByRole('button', { name: "I'm in!" }));
    expect(api.join).toHaveBeenCalledWith(ID, 'tok');
    expect(await screen.findByRole('alert')).toHaveTextContent('Your account is suspended.');
  });

  it('joins and leaves, reloading the details each time', async () => {
    const user = userEvent.setup();
    signedInAs(ME);
    api.getEvent.mockResolvedValueOnce(full()).mockResolvedValueOnce(full({ isGoing: true, goingCount: 6 }));
    api.join.mockResolvedValue(undefined);
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    await user.click(await screen.findByRole('button', { name: "I'm in!" }));
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeInTheDocument();
    expect(screen.getAllByText(/6 going/).length).toBeGreaterThan(0);

    api.leave.mockResolvedValue(undefined);
    api.getEvent.mockResolvedValueOnce(full());
    await user.click(screen.getByRole('button', { name: 'Leave' }));
    expect(api.leave).toHaveBeenCalledWith(ID);
    expect(await screen.findByRole('button', { name: "I'm in!" })).toBeInTheDocument();
  });

  it('drops back to the public view with no people after signing out, even after joining', async () => {
    const user = userEvent.setup();
    signedInAs(ME);
    api.getEvent.mockResolvedValueOnce(full()).mockResolvedValue(full({ isGoing: true, goingCount: 6 }));
    api.join.mockResolvedValue(undefined);
    const { container, rerender } = render(<HangoutView id={ID} k={undefined} initial={pub} />);
    await user.click(await screen.findByRole('button', { name: "I'm in!" }));
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeInTheDocument();

    signedOut();
    rerender(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(await screen.findByText("Host, who's going and the chat show after you sign in")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/@|maria|ion|Hosted by|Parcul Valea Morilor/i);
    expect(screen.queryByRole('region', { name: "Who's going" })).toBeNull();
    expect(container.querySelector('[data-slot="chat"]')).toBeNull();
  });

  it("never shows one account's signed-in view to the next", async () => {
    signedInAs(ME);
    api.getEvent.mockResolvedValueOnce(full({ locationName: 'First account place' }));
    const { rerender } = render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(await screen.findByText(/First account place/)).toBeInTheDocument();

    let resolve!: (e: EventDetail) => void;
    api.getEvent.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    signedInAs(HOST);
    rerender(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(screen.queryByText(/First account place/)).toBeNull();
    resolve(full({ isHost: true }));
    expect(await screen.findByText("You're hosting this one.")).toBeInTheDocument();
    expect(api.getEvent).toHaveBeenCalledTimes(2);
  });

  it('shares with the link token on this origin and says "Link copied"', async () => {
    const user = userEvent.setup();
    signedInAs(HOST);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    api.getEvent.mockResolvedValue(full({ isHost: true, isGoing: true, linkToken: 'tok-1' }));
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/e/${ID}?k=tok-1`);
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied');
  });

  it('uses the native share sheet when there is one', async () => {
    const user = userEvent.setup();
    signedInAs(ME);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      api.getEvent.mockResolvedValue(full());
      render(<HangoutView id={ID} k={undefined} initial={pub} />);
      await user.click(await screen.findByRole('button', { name: 'Share' }));
      expect(share).toHaveBeenCalledWith({ title: 'Board games night', url: `${location.origin}/e/${ID}` });
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });
});

describe('HostActions', () => {
  async function asHost(over: Partial<EventDetail> = {}) {
    signedInAs(HOST);
    api.getEvent.mockResolvedValue(full({ isHost: true, isGoing: true, ...over }));
    const user = userEvent.setup();
    render(<HangoutView id={ID} k={undefined} initial={pub} />);
    await screen.findByRole('region', { name: 'Host tools' });
    return user;
  }

  it('shows the host tools with an edit link and no join or leave', async () => {
    await asHost();
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', `/e/${ID}/edit`);
    expect(screen.queryByRole('button', { name: 'Leave' })).toBeNull();
    expect(screen.queryByRole('button', { name: "I'm in!" })).toBeNull();
  });

  it('deletes only after confirming, then goes home', async () => {
    const user = await asHost();
    api.deleteEvent.mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(api.deleteEvent).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this hangout?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete hangout' }));
    expect(api.deleteEvent).toHaveBeenCalledWith(ID);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith('/'));
  });

  it('repeats at the picked time and opens the copy', async () => {
    const user = await asHost();
    api.duplicateEvent.mockResolvedValue({ id: 'new-id' });
    await user.click(screen.getByRole('button', { name: 'Repeat' }));
    const input = screen.getByLabelText('New start');
    expect(input).toHaveAttribute('type', 'datetime-local');
    await user.clear(input);
    await user.type(input, '2031-02-03T19:30');
    await user.click(screen.getByRole('button', { name: 'Post again' }));
    expect(api.duplicateEvent).toHaveBeenCalledWith(ID, new Date('2031-02-03T19:30').toISOString());
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith('/e/new-id'));
  });

  it('shows a repeat error verbatim', async () => {
    const user = await asHost();
    api.duplicateEvent.mockRejectedValue(new ApiError('user_error', 'Start time must be in the future.', 400));
    await user.click(screen.getByRole('button', { name: 'Repeat' }));
    await user.clear(screen.getByLabelText('New start'));
    await user.type(screen.getByLabelText('New start'), '2031-02-03T19:30');
    await user.click(screen.getByRole('button', { name: 'Post again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Start time must be in the future.');
  });

  it('turns the share link on and off, and Share then carries the new token', async () => {
    const user = await asHost({ visibility: 'friends' });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    api.enableLink.mockResolvedValue({ token: 'fresh' });
    const toggle = screen.getByRole('switch', { name: 'Share link' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(api.enableLink).toHaveBeenCalledWith(ID);
    await vi.waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/e/${ID}?k=fresh`);

    api.disableLink.mockResolvedValue(undefined);
    await user.click(toggle);
    expect(api.disableLink).toHaveBeenCalledWith(ID);
    await vi.waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
  });
});

describe('HangoutView friends', () => {
  const open = async (over: Partial<EventDetail>, initial: PublicEventDetail = pub) => {
    api.getEvent.mockResolvedValue(full(over));
    render(<HangoutView id={ID} k={undefined} initial={initial} />);
    await screen.findByRole('group', { name: 'Host' });
  };

  it('shows no friends text and no invite button in the public view', async () => {
    const { container } = render(<HangoutView id={ID} k={undefined} initial={pub} />);
    expect(container.textContent).not.toMatch(/friend/i);
    expect(screen.queryByRole('button', { name: 'Invite friends' })).toBeNull();
  });

  it('says friends going before it starts and here while live', async () => {
    signedInAs(ME);
    await open({ friendsGoing: 2 });
    expect(screen.getAllByText(/2 friends going/).length).toBeGreaterThan(0);
  });

  it('says friends here while live', async () => {
    signedInAs(ME);
    const now = Date.now();
    await open({
      friendsGoing: 1,
      startsAt: new Date(now - 3_600_000).toISOString(),
      endsAt: new Date(now + 3_600_000).toISOString(),
    });
    expect(screen.getAllByText(/1 friend here/).length).toBeGreaterThan(0);
  });

  it('labels a private hangout Close friends', async () => {
    signedInAs(ME);
    await open({ visibility: 'private' });
    expect(screen.getByText('Close friends')).toBeInTheDocument();
  });

  it('invite button hidden for a non-host on a private hangout, shown for the host and on friends-only', async () => {
    signedInAs(ME);
    await open({ visibility: 'private', isHost: false });
    expect(screen.queryByRole('button', { name: 'Invite friends' })).toBeNull();
  });

  it('shows the invite button to the host of a private hangout', async () => {
    signedInAs(HOST);
    await open({ visibility: 'private', isHost: true });
    expect(screen.getByRole('button', { name: 'Invite friends' })).toBeInTheDocument();
  });

  it('shows the invite button on a friends-only hangout and opens the picker', async () => {
    const user = userEvent.setup();
    signedInAs(ME);
    await open({ visibility: 'friends' });
    await user.click(screen.getByRole('button', { name: 'Invite friends' }));
    expect(await screen.findByRole('dialog', { name: 'Invite friends' })).toBeInTheDocument();
    expect(api.friends).toHaveBeenCalled();
  });
});
