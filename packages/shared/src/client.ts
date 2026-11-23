import { z } from 'zod';

import {
  AdminMetricsSchema,
  type AdminReport,
  AdminReportListSchema,
  type ImportKey,
  type PendingImport,
  PendingImportListSchema,
  type SoftLaunchMetrics,
} from './admin';
import { ApiError, ApiErrorBody } from './errors';
import {
  type BBox,
  type EventDetail,
  EventDetailSchema,
  type EventInput,
  type EventList,
  EventListSchema,
  type Message,
  MessageSchema,
  type PublicEventDetail,
  PublicEventDetailSchema,
  type PublicEventList,
  PublicEventListSchema,
  type ListingList,
  ListingListSchema,
} from './events';
import {
  type Friend,
  FriendRequestsListSchema,
  type FriendRequest,
  FriendsListSchema,
  type Invite,
  InvitesListSchema,
} from './friends';
import { type Me, MeSchema } from './me';
import {
  BlockedListSchema,
  type BlockedUser,
  type PublicProfile,
  PublicProfileSchema,
  type ReportInput,
  type UpdateMeInput,
} from './profiles';
import { type TimeWindow, timeWindowRange } from './time-window';
import type { Vibe } from './vibes';

const IdSchema = z.object({ id: z.string() });
const TokenSchema = z.object({ token: z.string() });
const MessagesSchema = z.object({ messages: z.array(MessageSchema) });

export type BrowseQuery = { bbox: BBox; window: TimeWindow; vibe?: Vibe };

export type ApiClient = {
  getMe(): Promise<Me>;
  deleteMe(): Promise<void>;
  updateMe(input: UpdateMeInput): Promise<Me>;
  getProfile(id: string): Promise<PublicProfile>;
  block(id: string): Promise<void>;
  unblock(id: string): Promise<void>;
  report(input: ReportInput): Promise<void>;
  blocked(): Promise<{ blocked: BlockedUser[] }>;
  browsePublic(q: BrowseQuery): Promise<PublicEventList>;
  /** Imported events not on the map yet (signed in or not). */
  listings(): Promise<ListingList>;
  getPublicEvent(id: string, k?: string): Promise<PublicEventDetail>;
  browse(q: BrowseQuery): Promise<EventList>;
  getEvent(id: string, k?: string): Promise<EventDetail>;
  myEvents(): Promise<EventList>;
  createEvent(input: EventInput): Promise<{ id: string }>;
  updateEvent(id: string, input: EventInput): Promise<void>;
  deleteEvent(id: string): Promise<void>;
  duplicateEvent(id: string, startsAt: string): Promise<{ id: string }>;
  join(id: string, k?: string): Promise<void>;
  leave(id: string): Promise<void>;
  enableLink(id: string): Promise<{ token: string }>;
  disableLink(id: string): Promise<void>;
  messages(id: string, before?: string): Promise<{ messages: Message[] }>;
  sendMessage(id: string, body: string): Promise<Message>;
  friends(): Promise<{ friends: Friend[] }>;
  friendRequests(): Promise<{ requests: FriendRequest[] }>;
  sendFriendRequest(handle: string): Promise<void>;
  acceptFriendRequest(id: string): Promise<void>;
  declineFriendRequest(id: string): Promise<void>;
  removeFriend(id: string): Promise<void>;
  setCloseFriend(id: string, on: boolean): Promise<void>;
  invites(): Promise<{ invites: Invite[] }>;
  acceptInvite(id: string): Promise<void>;
  declineInvite(id: string): Promise<void>;
  inviteFriend(eventId: string, friendId: string): Promise<void>;
  /** Admins only (403 otherwise). */
  adminReports(): Promise<{ reports: AdminReport[] }>;
  adminResolveReport(id: string): Promise<void>;
  adminRemoveEvent(id: string): Promise<void>;
  adminBanUser(id: string): Promise<void>;
  adminMetrics(): Promise<{ metrics: SoftLaunchMetrics | null }>;
  adminImports(): Promise<{ imports: PendingImport[] }>;
  adminApproveImport(key: ImportKey): Promise<{ id: string }>;
  adminRejectImport(key: ImportKey): Promise<void>;
};

export type ApiClientOptions = {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  fetch?: typeof fetch;
};

type RequestOptions = {
  body?: unknown;
  headers?: Record<string, string>;
  /** false sends the call anonymously even when a token exists. */
  auth?: boolean;
};

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const base = opts.baseUrl.replace(/\/+$/, '');

  async function request(method: string, path: string, o: RequestOptions = {}): Promise<Response> {
    const doFetch = opts.fetch ?? fetch;
    const token = o.auth === false ? null : await opts.getToken();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...o.headers,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const init: RequestInit = { method, headers };
    if (o.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(o.body);
    }

    const res = await doFetch(`${base}${path}`, init);
    if (res.ok) return res;

    let parsed: ApiErrorBody | null = null;
    try {
      const result = ApiErrorBody.safeParse(await res.json());
      if (result.success) parsed = result.data;
    } catch {
      // non-JSON body (e.g. a proxy error page)
    }
    if (parsed) throw new ApiError(parsed.error.code, parsed.error.message, res.status);
    throw new ApiError('internal', `Request failed (${res.status}).`, res.status);
  }

  async function parse<S extends z.ZodType>(res: Response, schema: S): Promise<z.infer<S>> {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new ApiError('internal', 'The server returned an unreadable response.', res.status);
    }
    const result = schema.safeParse(body);
    if (!result.success) {
      throw new ApiError('internal', 'The server returned an unexpected response.', res.status);
    }
    return result.data;
  }

  function browseQs(q: BrowseQuery): string {
    const { from, to } = timeWindowRange(q.window, new Date());
    const p = new URLSearchParams({
      minLat: String(q.bbox.minLat),
      minLng: String(q.bbox.minLng),
      maxLat: String(q.bbox.maxLat),
      maxLng: String(q.bbox.maxLng),
    });
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    if (q.vibe) p.set('vibe', q.vibe);
    return `?${p.toString()}`;
  }
  const keyQs = (k?: string) => (k ? `?k=${encodeURIComponent(k)}` : '');
  const fr = (id: string) => `/friends/${encodeURIComponent(id)}`;
  const inv = (id: string) => `/invites/${encodeURIComponent(id)}`;
  const ev = (id: string) => `/events/${encodeURIComponent(id)}`;

  return {
    async getMe() {
      return parse(await request('GET', '/me'), MeSchema);
    },
    async deleteMe() {
      await request('DELETE', '/me');
    },
    async updateMe(input) {
      return parse(await request('PATCH', '/me', { body: input }), MeSchema);
    },
    async getProfile(id) {
      return parse(await request('GET', `/users/${encodeURIComponent(id)}`), PublicProfileSchema);
    },
    async block(id) {
      await request('PUT', `/users/${encodeURIComponent(id)}/block`);
    },
    async unblock(id) {
      await request('DELETE', `/users/${encodeURIComponent(id)}/block`);
    },
    async report(input) {
      await request('POST', '/reports', { body: input });
    },
    async blocked() {
      return parse(await request('GET', '/me/blocked'), BlockedListSchema);
    },
    async browsePublic(q) {
      const res = await request('GET', `/public/events${browseQs(q)}`, {
        auth: false,
      });
      return parse(res, PublicEventListSchema);
    },
    async listings() {
      return parse(await request('GET', '/public/listings', { auth: false }), ListingListSchema);
    },
    async getPublicEvent(id, k) {
      const res = await request('GET', `/public/events/${encodeURIComponent(id)}${keyQs(k)}`, {
        auth: false,
      });
      return parse(res, PublicEventDetailSchema);
    },
    async browse(q) {
      return parse(await request('GET', `/events${browseQs(q)}`), EventListSchema);
    },
    async getEvent(id, k) {
      return parse(await request('GET', `${ev(id)}${keyQs(k)}`), EventDetailSchema);
    },
    async myEvents() {
      return parse(await request('GET', '/me/events'), EventListSchema);
    },
    async createEvent(input) {
      return parse(await request('POST', '/events', { body: input }), IdSchema);
    },
    async updateEvent(id, input) {
      await request('PATCH', ev(id), { body: input });
    },
    async deleteEvent(id) {
      await request('DELETE', ev(id));
    },
    async duplicateEvent(id, startsAt) {
      return parse(await request('POST', `${ev(id)}/duplicate`, { body: { startsAt } }), IdSchema);
    },
    async join(id, k) {
      await request('POST', `${ev(id)}/join`, { body: k ? { k } : {} });
    },
    async leave(id) {
      await request('DELETE', `${ev(id)}/join`);
    },
    async enableLink(id) {
      return parse(await request('POST', `${ev(id)}/link`), TokenSchema);
    },
    async disableLink(id) {
      await request('DELETE', `${ev(id)}/link`);
    },
    async messages(id, before) {
      const qs = before ? `?before=${encodeURIComponent(before)}` : '';
      return parse(await request('GET', `${ev(id)}/messages${qs}`), MessagesSchema);
    },
    async sendMessage(id, body) {
      return parse(await request('POST', `${ev(id)}/messages`, { body: { body } }), MessageSchema);
    },
    async friends() {
      return parse(await request('GET', '/friends'), FriendsListSchema);
    },
    async friendRequests() {
      return parse(await request('GET', '/friends/requests'), FriendRequestsListSchema);
    },
    async sendFriendRequest(handle) {
      await request('POST', '/friends/requests', { body: { handle } });
    },
    async acceptFriendRequest(id) {
      await request('POST', `/friends/requests/${encodeURIComponent(id)}/accept`);
    },
    async declineFriendRequest(id) {
      await request('POST', `/friends/requests/${encodeURIComponent(id)}/decline`);
    },
    async removeFriend(id) {
      await request('DELETE', fr(id));
    },
    async setCloseFriend(id, on) {
      await request(on ? 'PUT' : 'DELETE', `${fr(id)}/close`);
    },
    async invites() {
      return parse(await request('GET', '/invites'), InvitesListSchema);
    },
    async acceptInvite(id) {
      await request('POST', `${inv(id)}/accept`);
    },
    async declineInvite(id) {
      await request('POST', `${inv(id)}/decline`);
    },
    async inviteFriend(eventId, friendId) {
      await request('POST', `${ev(eventId)}/invites`, { body: { friendId } });
    },
    async adminReports() {
      return parse(await request('GET', '/admin/reports'), AdminReportListSchema);
    },
    async adminResolveReport(id) {
      await request('POST', `/admin/reports/${encodeURIComponent(id)}/resolve`);
    },
    async adminRemoveEvent(id) {
      await request('DELETE', `/admin/events/${encodeURIComponent(id)}`);
    },
    async adminBanUser(id) {
      await request('POST', `/admin/users/${encodeURIComponent(id)}/ban`);
    },
    async adminMetrics() {
      return parse(await request('GET', '/admin/metrics'), AdminMetricsSchema);
    },
    async adminImports() {
      return parse(await request('GET', '/admin/imports'), PendingImportListSchema);
    },
    async adminApproveImport(key) {
      return parse(await request('POST', '/admin/imports/approve', { body: key }), IdSchema);
    },
    async adminRejectImport(key) {
      await request('POST', '/admin/imports/reject', { body: key });
    },
  };
}
