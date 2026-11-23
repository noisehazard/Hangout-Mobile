import { ApiError } from '@hangout/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { api } = vi.hoisted(() => ({
  api: {
    adminImports: vi.fn(),
    adminReports: vi.fn(),
    adminMetrics: vi.fn(),
    adminApproveImport: vi.fn(),
    adminRejectImport: vi.fn(),
    adminResolveReport: vi.fn(),
    adminRemoveEvent: vi.fn(),
    adminBanUser: vi.fn(),
  },
}));
let sessionState: Record<string, unknown>;

vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => sessionState }));
vi.mock('@/components/useRequireAuth', () => ({ useRequireAuth: () => vi.fn() }));

import { AdminView } from './AdminView';

const admin = { id: 'u1', handle: 'dax', verified: true, isAdmin: true, avatarUrl: null, isAnonymous: false };
const HAMLET = {
  sourceId: 'afisha',
  externalId: '100673',
  source: 'afisha.md',
  title: 'Hamlet',
  description: null,
  vibe: 'Chill',
  locationName: 'Teatrul Satiricus',
  lat: 47.02,
  lng: 28.83,
  startsAt: '2026-11-26T16:30:00.000Z',
  endsAt: '2026-11-26T18:30:00.000Z',
  url: 'https://afisha.md/ro/event/100673',
};
const COURSE = { ...HAMLET, externalId: '100392', title: 'School prep course', url: null };
const EVENT_REPORT = {
  id: 'r1',
  targetType: 'event',
  targetId: 'e1',
  reason: 'Spam or scam',
  reporterHandle: 'ana',
  createdAt: '2026-11-22T10:00:00.000Z',
};
const USER_REPORT = { ...EVENT_REPORT, id: 'r2', targetType: 'user', targetId: 'p1', reason: 'Inappropriate' };

const signedIn = (me: unknown) => {
  sessionState = { session: { user: { id: 'u1', is_anonymous: false } }, me, loading: false };
};

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  signedIn(admin);
  api.adminImports.mockResolvedValue({ imports: [HAMLET, COURSE] });
  api.adminReports.mockResolvedValue({ reports: [EVENT_REPORT, USER_REPORT] });
  api.adminMetrics.mockResolvedValue({
    metrics: {
      livePerDay: 1.5,
      opensWithEventPct: null,
      otherHosts14d: 1,
      repeatAttendancePct: null,
      joinsPerHangout: null,
      events14d: 9,
      opens14d: 40,
    },
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('AdminView', () => {
  it('a signed-in non-admin sees a short note and nothing is loaded', () => {
    signedIn({ ...admin, isAdmin: false });
    render(<AdminView />);
    expect(screen.getByText('This page is for Hangout admins.')).toBeInTheDocument();
    expect(api.adminImports).not.toHaveBeenCalled();
    expect(api.adminReports).not.toHaveBeenCalled();
  });

  it('lists imported events with their source and original link', async () => {
    render(<AdminView />);
    const list = await screen.findByRole('list', { name: 'Imported events waiting for approval' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('From afisha.md')).toBeInTheDocument();
    const link = within(items[0]!).getByRole('link', { name: 'See the original listing ↗' });
    expect(link).toHaveAttribute('href', HAMLET.url);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(items[1]!).queryByRole('link')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Waiting for approval (2)' })).toBeInTheDocument();
  });

  it('approve puts it on the map, drops it from the list and links to the hangout', async () => {
    api.adminApproveImport.mockResolvedValue({ id: 'new-event' });
    const user = userEvent.setup();
    render(<AdminView />);
    await user.click(await screen.findByRole('button', { name: 'Approve Hamlet' }));
    expect(api.adminApproveImport).toHaveBeenCalledWith({ sourceId: 'afisha', externalId: '100673' });
    expect(await screen.findByText(/“Hamlet” is on the map\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See it' })).toHaveAttribute('href', '/e/new-event');
    expect(screen.queryByRole('button', { name: 'Approve Hamlet' })).toBeNull();
  });

  it('reject asks first; cancelling does nothing', async () => {
    const user = userEvent.setup();
    render(<AdminView />);
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await user.click(await screen.findByRole('button', { name: 'Reject School prep course' }));
    expect(api.adminRejectImport).not.toHaveBeenCalled();

    api.adminRejectImport.mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: 'Reject School prep course' }));
    expect(api.adminRejectImport).toHaveBeenCalledWith({ sourceId: 'afisha', externalId: '100392' });
    expect(await screen.findByText('Rejected “School prep course”.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject School prep course' })).toBeNull();
  });

  it('a failed approval shows the server message and keeps the event', async () => {
    api.adminApproveImport.mockRejectedValue(new ApiError('user_error', 'This event has already ended', 400));
    const user = userEvent.setup();
    render(<AdminView />);
    await user.click(await screen.findByRole('button', { name: 'Approve Hamlet' }));
    expect(await screen.findByText('This event has already ended')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve Hamlet' })).toBeEnabled();
  });

  it('reports: remove the hangout, ban the user, dismiss; each reloads the list', async () => {
    api.adminRemoveEvent.mockResolvedValue(undefined);
    api.adminBanUser.mockResolvedValue(undefined);
    api.adminResolveReport.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AdminView />);
    const list = await screen.findByRole('list', { name: 'Open reports' });
    expect(within(list).getByRole('link', { name: 'Open the hangout' })).toHaveAttribute('href', '/e/e1');
    expect(within(list).getByRole('link', { name: 'Open the profile' })).toHaveAttribute('href', '/user/p1');

    await user.click(within(list).getByRole('button', { name: 'Remove hangout' }));
    expect(api.adminRemoveEvent).toHaveBeenCalledWith('e1');
    await user.click(within(list).getByRole('button', { name: 'Ban user' }));
    expect(api.adminBanUser).toHaveBeenCalledWith('p1');
    await user.click(within(list).getAllByRole('button', { name: 'Dismiss' })[0]!);
    expect(api.adminResolveReport).toHaveBeenCalledWith('r1');
    expect(api.adminReports).toHaveBeenCalledTimes(4);
  });

  it('metrics: values against targets, a dash for no data', async () => {
    render(<AdminView />);
    const list = await screen.findByRole('list', { name: 'Soft-launch metrics' });
    expect(within(list).getByText('1.5')).toBeInTheDocument();
    expect(within(list).getAllByText('—')).toHaveLength(3);
    expect(screen.getByText(/9 hangouts and 40 app opens/)).toBeInTheDocument();
  });

  it('nothing waiting and no reports', async () => {
    api.adminImports.mockResolvedValue({ imports: [] });
    api.adminReports.mockResolvedValue({ reports: [] });
    render(<AdminView />);
    expect(await screen.findByText('Nothing is waiting.')).toBeInTheDocument();
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });
});
