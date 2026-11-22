import type { Message } from '@hangout/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api } = vi.hoisted(() => ({ api: { messages: vi.fn(), sendMessage: vi.fn() } }));
vi.mock('@/lib/api', () => ({ api }));
vi.mock('@/lib/realtime', () => ({ subscribeToMessages: () => () => undefined }));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => ({ session: { user: { id: ME } } }) }));

import { Chat } from './Chat';

const ME = '33333333-3333-4333-8333-333333333333';
const EVENT = '11111111-1111-4111-8111-111111111111';
const m = (n: number, id: string, handle: string, body: string): Message => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  body,
  createdAt: new Date(Date.UTC(2030, 0, 1, 12, 0, n)).toISOString(),
  author: { id, handle, avatarUrl: null },
});

beforeEach(() => {
  api.messages.mockReset();
  api.sendMessage.mockReset();
  api.messages.mockResolvedValue({ messages: [m(1, 'x', 'maria', 'Who brings snacks?')] });
});

describe('Chat', () => {
  it('lets someone going read and send', async () => {
    const user = userEvent.setup();
    api.sendMessage.mockResolvedValue(m(2, ME, 'ion', 'Me!'));
    render(<Chat eventId={EVENT} isGoing />);
    expect(await screen.findByText('Who brings snacks?')).toBeInTheDocument();
    expect(screen.getByText('@maria')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Message'), '  Me!  ');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(api.sendMessage).toHaveBeenCalledWith(EVENT, 'Me!');
    expect(await screen.findByText('Me!')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('replaces the input with "Join to chat" when not going, but still shows messages', async () => {
    render(<Chat eventId={EVENT} isGoing={false} />);
    expect(await screen.findByText('Who brings snacks?')).toBeInTheDocument();
    expect(screen.getByText('Join to chat')).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).toBeNull();
  });

  it('links another author to their profile but not your own', async () => {
    api.messages.mockResolvedValue({ messages: [m(1, 'x', 'maria', 'Hi'), m(2, ME, 'ion', 'Yo')] });
    render(<Chat eventId={EVENT} isGoing />);
    expect(await screen.findByRole('link', { name: '@maria' })).toHaveAttribute('href', '/user/x');
    expect(screen.queryByRole('link', { name: '@ion' })).toBeNull();
  });

  it('an author with no handle reads "friend", linked', async () => {
    api.messages.mockResolvedValue({ messages: [{ ...m(1, 'x', 'maria', 'Hi'), author: { id: 'x', handle: null, avatarUrl: null } }] });
    render(<Chat eventId={EVENT} isGoing />);
    expect(await screen.findByRole('link', { name: 'friend' })).toHaveAttribute('href', '/user/x');
  });
});
