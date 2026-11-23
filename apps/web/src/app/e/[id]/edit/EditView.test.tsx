import { ApiError, type EventDetail, type EventInput, EventInputSchema } from '@hangout/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, gate, push } = vi.hoisted(() => ({
  api: { getEvent: vi.fn(), updateEvent: vi.fn(), createEvent: vi.fn() },
  gate: vi.fn(),
  push: vi.fn(),
}));
let sessionState: { session: unknown; loading: boolean };

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => sessionState }));
vi.mock('@/components/useRequireAuth', () => ({ useRequireAuth: () => gate }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// The real form is covered by EventForm.test.tsx; here it only hands its starting values back.
vi.mock('@/components/EventForm', () => ({
  EventForm: ({ initial, onSubmit }: { initial?: EventInput; onSubmit: (i: EventInput) => Promise<void> }) => (
    <button type="button" data-initial={JSON.stringify(initial ?? null)} onClick={() => void onSubmit(initial ?? INPUT)}>
      submit form
    </button>
  ),
}));

import { CreateView } from '../../../create/CreateView';
import { EditView, toEventInput } from './EditView';

const ID = '11111111-1111-4111-8111-111111111111';
const HOST = '22222222-2222-4222-8222-222222222222';

const INPUT: EventInput = {
  title: 'Coffee',
  description: '',
  vibe: 'Coffee',
  latitude: 47,
  longitude: 28.8,
  locationName: null,
  startsAt: '2030-01-01T10:00:00.000Z',
  endsAt: '2030-01-01T12:00:00.000Z',
  photoUrl: null,
  precision: 'approx',
  visibility: 'public',
};

const detail = (over: Partial<EventDetail> = {}): EventDetail => ({
  id: ID,
  title: 'Board games night',
  vibe: 'Chill',
  photoUrl: 'http://127.0.0.1:54321/storage/v1/object/public/event-photos/1-abcdefgh.jpg',
  latitude: 47.0105,
  longitude: 28.8638,
  startsAt: '2030-01-01T17:00:00.000Z',
  endsAt: '2030-01-01T20:00:00.000Z',
  goingCount: 1,
  business: null,
  source: null,
  host: { id: HOST, handle: 'maria', avatarUrl: null },
  approximate: false,
  visibility: 'friends',
  friendsGoing: 0,
  locationName: 'Parcul Valea Morilor',
  description: 'Bring a game',
  attendees: [],
  isHost: true,
  isGoing: true,
  linkToken: null,
  precision: 'exact',
  ...over,
});

const signedIn = () => (sessionState = { session: { user: { id: HOST, is_anonymous: false } }, loading: false });

beforeEach(() => {
  api.updateEvent.mockResolvedValue(undefined);
});

describe('sign-in gate', () => {
  it('opens the sign-in dialog once when signed out and stays on the page', () => {
    sessionState = { session: null, loading: false };
    const { rerender } = render(<EditView id={ID} />);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Sign in to edit your hangout')).toBeInTheDocument();
    expect(api.getEvent).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    rerender(<EditView id={ID} />);
    expect(gate).toHaveBeenCalledTimes(1);
  });

  it('waits for the session before asking', () => {
    sessionState = { session: null, loading: true };
    render(<CreateView />);
    expect(gate).not.toHaveBeenCalled();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
  });
});

describe('EditView', () => {
  beforeEach(signedIn);

  it('tells a non-host they can only edit their own hangouts', async () => {
    api.getEvent.mockResolvedValue(detail({ isHost: false }));
    render(<EditView id={ID} />);
    expect(await screen.findByText('You can only edit your own hangouts.')).toBeInTheDocument();
    expect(screen.queryByText('submit form')).not.toBeInTheDocument();
  });

  it('prefills the host\'s hangout, including its precision, saves it and opens the hangout page', async () => {
    const user = userEvent.setup();
    api.getEvent.mockResolvedValue(detail());
    render(<EditView id={ID} />);

    const form = await screen.findByText('submit form');
    const initial = JSON.parse(form.getAttribute('data-initial')!) as EventInput;
    expect(EventInputSchema.safeParse(initial).success).toBe(true);
    expect(initial).toMatchObject({ precision: 'exact', visibility: 'friends', locationName: 'Parcul Valea Morilor' });

    await user.click(form);
    expect(api.updateEvent).toHaveBeenCalledWith(ID, initial);
    expect(push).toHaveBeenCalledWith(`/e/${ID}`);
  });

  it('says so when the hangout is gone', async () => {
    api.getEvent.mockRejectedValue(new ApiError('not_found', 'Not found', 404));
    render(<EditView id={ID} />);
    expect(await screen.findByText('This hangout is private or no longer exists')).toBeInTheDocument();
  });

  it('offers a retry when the API is down', async () => {
    const user = userEvent.setup();
    api.getEvent.mockRejectedValueOnce(new ApiError('internal', 'Request failed (503).', 503)).mockResolvedValue(detail());
    render(<EditView id={ID} />);
    expect(await screen.findByText("Couldn't load this hangout. Try again.")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('submit form')).toBeInTheDocument();
  });
});

describe('toEventInput', () => {
  it('drops a vibe the form does not offer', () => {
    expect(toEventInput(detail({ vibe: 'Karaoke' })).vibe).toBeNull();
  });
});

describe('CreateView', () => {
  beforeEach(signedIn);

  it('creates the hangout and opens its page', async () => {
    const user = userEvent.setup();
    api.createEvent.mockResolvedValue({ id: ID });
    render(<CreateView />);
    await user.click(screen.getByText('submit form'));
    expect(api.createEvent).toHaveBeenCalledWith(INPUT);
    expect(push).toHaveBeenCalledWith(`/e/${ID}`);
  });
});
