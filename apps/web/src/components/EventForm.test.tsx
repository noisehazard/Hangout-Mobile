import { ApiError, type EventInput, EventInputSchema, VIBES } from '@hangout/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/dynamic', () => ({
  default: () =>
    function LocationPickerStub() {
      return <div data-testid="location-picker" />;
    },
}));
vi.mock('@/lib/photo-upload', () => ({ resizeToJpeg: vi.fn(), uploadEventPhoto: vi.fn() }));

import { DEFAULT_CENTER } from '@/lib/geo';

import { EventForm } from './EventForm';

const HOUR = 3_600_000;

const initial: EventInput = {
  title: 'Board games night',
  description: 'Bring a game',
  vibe: 'Chill',
  latitude: 47.02,
  longitude: 28.84,
  locationName: 'Parcul Valea Morilor',
  startsAt: '2030-01-01T17:00:00.000Z',
  endsAt: '2030-01-01T20:00:00.000Z',
  photoUrl: null,
  precision: 'exact',
  visibility: 'friends',
};

const submitButton = () => screen.getByRole('button', { name: /post hangout|save changes/i });

describe('EventForm', () => {
  it('shows the app\'s message when the end is before the start, and does not submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm initial={initial} onSubmit={onSubmit} />);

    const starts = screen.getByLabelText('Starts') as HTMLInputElement;
    const ends = screen.getByLabelText('Ends');
    // One hour before the start, in the same local-time format the input uses.
    const [date, time] = starts.value.split('T');
    const earlier = `${date}T${String(Number(time.slice(0, 2)) - 1).padStart(2, '0')}${time.slice(2)}`;
    fireEvent.change(ends, { target: { value: earlier } });

    expect(screen.getByText('End time must be after the start.')).toBeInTheDocument();
    await user.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits a schema-valid hangout with the app\'s defaults: starts in 1 h, ends in 3 h, public, approximate', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText(/what.s happening/i), '  Sunset drinks  ');
    const before = Date.now();
    await user.click(submitButton());

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const input = onSubmit.mock.calls[0][0] as EventInput;
    expect(EventInputSchema.safeParse(input).success).toBe(true);
    expect(input).toMatchObject({
      title: 'Sunset drinks',
      description: '',
      vibe: null,
      latitude: DEFAULT_CENTER.lat,
      longitude: DEFAULT_CENTER.lng,
      locationName: null,
      photoUrl: null,
      precision: 'approx',
      visibility: 'public',
    });
    // datetime-local keeps whole minutes, so allow a minute of rounding either way.
    expect(Math.abs(Date.parse(input.startsAt) - (before + HOUR))).toBeLessThan(2 * 60_000);
    expect(Date.parse(input.endsAt) - Date.parse(input.startsAt)).toBe(2 * HOUR);
  });

  it('offers exactly the shared vibe list, and a vibe can be picked and cleared', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm initial={initial} onSubmit={onSubmit} />);

    const group = screen.getByRole('group', { name: 'Vibe' });
    const names = within(group)
      .getAllByRole('button')
      .map((b) => b.textContent?.replace(/^\P{L}+/u, '').trim());
    expect(names).toEqual([...VIBES]);

    const chill = within(group).getByRole('button', { name: /chill/i });
    expect(chill).toHaveAttribute('aria-pressed', 'true');
    await user.click(chill);
    expect(chill).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(group).getByRole('button', { name: /music/i }));
    await user.click(submitButton());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ vibe: 'Music' });
  });

  it('uses the app\'s visibility wording', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm initial={initial} onSubmit={onSubmit} />);

    const group = screen.getByRole('radiogroup', { name: 'Who can see this' });
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      'Public',
      'Friends only',
      'Invite only',
    ]);
    await user.click(within(group).getByLabelText('Invite only'));
    await user.click(submitButton());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ visibility: 'private' });
  });

  it('prefills an edit and submits the same hangout back unchanged', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm initial={initial} onSubmit={onSubmit} />);

    expect(screen.getByLabelText(/what.s happening/i)).toHaveValue('Board games night');
    expect(screen.getByRole('switch', { name: 'Show exact location' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onSubmit).toHaveBeenCalledWith(initial);
  });

  it('keeps the length when the start moves', () => {
    render(<EventForm initial={initial} onSubmit={vi.fn()} />);
    const starts = screen.getByLabelText('Starts') as HTMLInputElement;
    const ends = screen.getByLabelText('Ends') as HTMLInputElement;
    const lengthBefore = Date.parse(ends.value) - Date.parse(starts.value);

    fireEvent.change(starts, { target: { value: '2030-02-03T10:15' } });
    expect(Date.parse(ends.value) - Date.parse('2030-02-03T10:15')).toBe(lengthBefore);
    expect(screen.getByText('Lasts 3h')).toBeInTheDocument();
  });

  it('asks for a title instead of submitting an empty one', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<EventForm onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/what.s happening/i), '   ');
    await user.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Give your hangout a title.')).toBeInTheDocument();
  });

  it('shows the API\'s refusal verbatim and lets the host try again', async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('forbidden', 'You are banned from hosting.', 403))
      .mockResolvedValueOnce(undefined);
    render(<EventForm initial={initial} onSubmit={onSubmit} />);

    await user.click(submitButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('You are banned from hosting.');
    await user.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('stays disabled after a successful submit, so a second click cannot post a duplicate', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<EventForm initial={initial} onSubmit={onSubmit} />);

    await user.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const button = await screen.findByRole('button', { name: 'Saving…' });
    expect(button).toBeDisabled();
    await user.click(button);
    fireEvent.submit(container.querySelector('form')!);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('falls back to a friendly message when the API is down', async () => {
    const user = userEvent.setup();
    render(<EventForm initial={initial} onSubmit={vi.fn().mockRejectedValue(new ApiError('internal', 'Request failed (503).', 503))} />);
    await user.click(submitButton());
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your hangout. Try again.");
  });
});
