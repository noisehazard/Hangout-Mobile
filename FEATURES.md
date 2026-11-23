# Hangout — Implemented Features

A living record of what the app currently does. **Update this file whenever functionality is added, changed, or removed.**

_Last updated: 2026-08-16 (metrics, rate limits, repeat hangout)_

## Overview

Hangout is an Android-first (Expo / React Native) app for broadcasting and discovering hangouts happening *now* at a location, shown on a live map, with friends and open discovery both first-class. Backend is Supabase (Postgres + PostGIS, Auth, Storage, Realtime, RLS).

Four bottom tabs: **Discover**, **Create**, **Friends**, **You**.

- **Feedback** — actions report their outcome in a toast above the tab bar.
  Messages our own SQL raised (Postgres `P0001`) are shown verbatim; any other
  database or network error shows a plain fallback and is logged instead.
  Confirmations (delete, block, remove friend) stay as dialogs.

## Identity & accounts

- **Anonymous by default** — a session is created on first open; the app never sits signed-out.
- **Email upgrade** — anonymous users can attach an email and confirm a **6-digit OTP** to become *verified*, preserving the same account/profile (`You` tab). Requires custom SMTP configured in Supabase, and the `{{ .Token }}` variable in the *Change Email Address* template — without it the mail carries only a link and the in-app code entry has nothing to match.
- **Google sign-in** — "Continue with Google" on the You tab links a Google identity to the **existing anonymous account** via `linkIdentity`, so the handle, hosted events and friendships survive. Google supplies a pre-confirmed email, which trips the verification trigger and sets `verified` with no email delivery involved. Needs Supabase *manual linking* enabled, and an Android OAuth client per signing key — the debug and EAS release keystores have different SHA-1s, and a missing one fails with `DEVELOPER_ERROR` (code 10). Hidden in Expo Go, which cannot load the native module.
- **Verified-to-act gating** — anyone can browse; **creating or joining** an event requires a verified account, enforced server-side and prompted in the UI.
- **Handles** — every profile has a unique, case-insensitive handle; editable on the You tab and during onboarding.
- **Profile photo** — set, replace, or remove an avatar from the You tab (square-cropped, stored in a per-user `avatars` bucket). Avatars appear in the friends list, attendee lists, and blocked-users screen.
- **Roles/flags** — profiles carry `verified`, `banned`, and `is_admin`. Banned users cannot create or join.
- **Account deletion** — a "Delete account" action on the You tab (double-confirmed) permanently removes the account and all owned data (profile, events, messages, friends, etc.), then re-anonymizes.

## Legal & distribution

- **Privacy Policy + Terms** — in-app `/legal` screen (linked from You → "Privacy & Terms"). Template text; bracketed fields (`[DATE]`, `[CONTACT EMAIL]`, `[JURISDICTION]`) must be filled/reviewed before launch. Google Play also requires the policy at a **public URL**, which is not yet hosted.
- **Support** — You → "Help & feedback" opens a pre-addressed email with the user's handle, app version, and device attached. Contact details and the legal copy's operator/jurisdiction live in `src/lib/contact.ts`; the operator and governing law are still placeholders and Play review will reject them.
- **EAS build config** — `eas.json` with `development` (dev client, for push testing), `preview` (internal APK), and `production` (Play app-bundle) profiles; `app.json` has Android package `com.hangout.app`. Actual builds require an Expo account (`npx eas build --profile <name> --platform android`).

## Onboarding

- First-run flow (once per install): **welcome → pick a handle → enable location**. Steps are skippable. (Notification priming deferred until push lands.)

## Discover (map)

- **Leaflet + OpenStreetMap** map in a WebView (no API key). Centers on **Chișinău** in development; GPS in production (with fallback).
- Event **cloud bubbles**, clustered when close; tapping opens a bottom sheet with event card(s).
- **Opening animation** — on first launch, the 3 most popular events pop in as clouds in a triangle, then fly to their real map pins as the map fades up.
- **Dev test events** (`Test 1/2/3`) are always shown first in development (`__DEV__` only).
- Bottom sheet closes on outside tap or when opening details.
- **Vibe filter** — a chip bar (Drinks, Sports, Coffee, Music, Food, Chill) filters the map's bubbles to one vibe; tap the active chip to clear. Client-side over the loaded events.

## Events

- **Repeat a hangout** — the host's options menu offers "Repeat this hangout" (tomorrow / next week, same time), re-posting the same place and details with the original duration preserved. Past start times are never offered.
- **Create / edit / delete** (host only) with title, description, optional photo, theme/vibe, start time, and an end time / TTL (auto-cleaned hourly).
- **Location picker** with place search + reverse geocoding; drag-to-move pin.
- **Per-event location privacy** — host chooses **Exact** or **Approximate** (default Approximate). Approximate events show a **deterministic fuzzed point** (~±330 m) and an area circle + note to non-members; the true spot is revealed to the host, accepted friends, and anyone who has joined.
- **Visibility** — each hangout is **Public** (on the map for everyone), **Friends only** (on the map only for the host's friends), or **Invite only** (value `private`, becoming **Close friends** in the apps: only the host, the host's close friends and people the host invited can see it on their map, open it or join; a declined invite no longer counts, and only the host can invite people to it). Close friends are a private per-user list of accepted friends (`add_close_friend` / `remove_close_friend` / `list_close_friend_ids`); nobody else can read it and nobody is told they're on one, and it is cleared by an unfriend or a block. Enforced server-side via `can_access_event` / `can_access_event_row`.
- **Event detail** — map, description, host, time, theme, openness, friends-going count, who's-going, chat, share, join, and (host) edit/delete.
- **Share links** — a Share button on event detail sends `<share host>/e/<id>` (plus a `?k=` token for non-public events), which deep-links into the app via the `hangout://` scheme. The host comes from `EXPO_PUBLIC_SHARE_HOST` and defaults to a placeholder — no domain is registered and the landing site that performs the redirect is still to be built, so shared links do not resolve yet. The token is a **doorknob**: two `security definer` RPCs check it once at the door, and after joining the caller is an ordinary attendee, so `can_access_event` and every RLS policy are untouched. Blocks, bans, expiry, the verified-to-join gate and location fuzzing all still apply to a link holder. The host mints a token on first share (confirmed for friends/private events) and can revoke it from the options menu, which rotates it and kills every link already sent. The `https` redirect site is not hosted yet, so links currently resolve only for people who already have the app.
- **Imported events** — a daily job (GitHub Actions, 05:00 UTC; `scripts/import-events`) brings real Chișinău events in from Luma club calendars (Founders Running Club, a Saturday run) and from afisha.md once the venue has coordinates: the importer finds most venues itself in an OpenStreetMap address book of Chișinău (by name, then street address; rebuilt weekly from Geofabrik's Moldova extract, © OpenStreetMap contributors), and the owner enters or corrects the rest with `set_venue` (see `scripts/local-db.md`, "Afisha venues"). They show up as public hangouts hosted by the verified "Hangout" profile, with the description "Organised by <organiser>. Details and tickets: <url>". On the website each one carries a "From afisha.md" / "From Luma" tag on its card and its page, where the tag also links to the original listing (new tab). Afisha events whose venue has no coordinates yet still appear, as a list under "More events in Chișinău" on Discover (below the hangouts, only while looking at Chișinău, following the vibe and time filters): time, title, venue and a "From afisha.md" tag, each row opening the afisha page in a new tab; no joining or chat. The list needs no approval (the owner hides one with `reject_imported_event`), and leaves out online events and ones afisha places in another town. Only events starting within 14 days and 25 km of Chișinău are imported, at most 60 at a time; an event the source drops, cancels or moves out of that window is removed. Luma events publish automatically; afisha events wait for the owner's approval (`approve_imported_event` / `reject_imported_event`). Imported hangouts have no human host: people can join and chat, but moderation happens only through reports and admin (the owner); friend requests to @Hangout stay pending and chat notifications to the host go nowhere. Afisha RO/RU listings of one show can occasionally both reach the pending queue (reject the duplicate).
- **Join** ("I'm in") — verified users; **Who's going** attendee list is shown to verified users only (everyone sees the count).

## Friends

- Add by **@handle**, incoming **requests** (accept/decline), friends list with **presence** ("At <event>" when a friend is hosting/attending a live event) and **friends-going** counts on events.
- Remove a friend.
- **Event invites** — invite an accepted friend to an event; invitee sees an **Event invites** section on the Friends tab and can **Join** (joins the event) or **Ignore**. Invite screen reachable from the event detail.
- **Public profiles** — tap anyone (attendee list, friends, chat) to open their profile: avatar, handle, verified badge, member-since, and mutual-friends count, with relationship-aware actions (add / accept / remove friend, block, report).
- **Public profiles on the web** — `/user/<id>` (sign-in required) shows avatar, handle, verified tick, member-since and mutual friends, with the primary action for the relationship (edit, add friend, request sent, accept/decline, friends and remove) and a menu to report (Inappropriate, Spam or scam, Safety concern) or block. Someone who blocked you is a 404; someone you blocked shows only their handle and Unblock. Friend rows, requests, the host and attendees on a hangout, and chat authors link there; logged-out views never do.
- **Activity feed** — a bell button on the Friends tab opens `/activity`, a time-sorted feed of friends hosting or joining live/upcoming hangouts; tap a row for the event, tap an avatar for the profile.

## Notifications

- **Push notifications** — a nudge for a friend request, an accepted request, a hangout
  invite, and a new message in a hangout you joined. Delivery is Expo Push: the
  `notification_outbox` triggers (migration 0016) queue a row, the `send-push` Edge
  Function drains it, and the device registers its Expo token through
  `register_push_token` (0015).
- **Opt-in, not on launch** — the app never shows the system prompt at start-up. It
  re-registers silently only when permission is already granted; You → **Notifications**
  is where you actually turn them on, after a screen explaining what you get. If
  notifications were hard-blocked, that screen offers **Open settings** instead. In Expo Go
  or on an emulator it says so rather than failing silently. Same for an iOS build signed
  with a free Apple ID, which has no `aps-environment` entitlement and so can never be
  issued an APNs token — see `docs/ios-free-sideload.md`.
- **Tap to open** — each notification carries a `data.url`, and tapping one opens that
  screen (friends, a profile, a hangout), including from a cold start. The path is checked
  against an allowlist of in-app routes first, so a payload can't push the app somewhere
  unexpected.

## Chat

- **Realtime chat** per event (Supabase Realtime), for people who've joined.

## Safety & moderation

- **Block** a user (from the event menu) — symmetric: blocked users disappear from each other's map, attendee lists, chat, and friends, and can't friend each other; blocking also severs any friendship.
- **Manage blocked users** — a **Blocked users** screen (`/blocked`, linked from the You tab) lists everyone you've blocked and lets you unblock them.
- **Report** an event or user (canned reasons) from the event menu.
- **Admin** (profiles with `is_admin`) — a **Reports** screen (`/admin`, linked from the You tab) to remove an event, ban a user, or dismiss a report.
- **Soft-launch metrics** — the `/admin` screen leads with the five metrics from the supply plan (live hangouts per day, share of app opens with something in radius, hosts other than you in 14 days, repeat attendance, joins per hangout), each against its target and coloured green/red. A dash means no data yet, which is deliberately distinct from zero. The `metrics-digest` Edge Function sends the same numbers to the operator's Telegram weekly; it counts non-admin hosts, since a service-role call has no `auth.uid()`.
- **Rate limits** — `check_rate_limit` caps event creation at 10/hour and joins at 40/hour per account, raising a user-facing message. Helpers exist for messages, friend requests and reports.
- **Diagnostics** — handled and unhandled client errors are logged to `client_errors` (account id, device model, OS version, error detail), readable only by admins and auto-deleted after 30 days. The `error-alert` Edge Function pushes crashes to Telegram immediately and a daily digest of everything else. Disclosed in the in-app privacy policy.

## Web (`apps/web`)

- **Public pages** — Next.js (App Router) site with a landing page, `/privacy` and `/terms` (server-rendered static pages built from the same `LEGAL` copy the app uses, no session or cookie), and `/delete-account`.
- **Web account deletion** — `/delete-account` explains in-app deletion, then lets a user with a verified email sign in by emailed code (`signInWithOtp` with `shouldCreateUser: false`, then `verifyOtp`), confirm, and call `DELETE /v1/me`. Anonymous accounts can only be deleted in the app. Requires the Supabase Magic Link email template to contain `{{ .Token }}`.
- **App shell** — header (logo, search pill, + Create, Sign in or avatar menu) on md+, the app's bottom tabs on phones, and email-code sign-in. `/app` redirects to `/`.
- **Discover (`/`)** — Airbnb-style: hangout cards in a 2–3 column grid (left 60%) with a sticky Leaflet/OpenStreetMap map (right 40%); on phones the card list plus a floating Map/List switch, with a tapped pin's card shown over the map. Cards show the photo (or the vibe colour and emoji), title, vibe, time ("Tonight 19:00", "Happening now"), `~X km` from the search centre and "N going"; signed-in cards add the host's avatar and "· X friends" (the list API returns no attendees, so no attendee faces), and a verified business host's name. Pins carry the vibe emoji and a short time and cluster when close; hovering a card highlights its pin, clicking a pin scrolls to its card and keeps both highlighted until another pick or a click on empty map. The search pill picks the place (Nominatim search on Enter or the Search button only, never as-you-type per Nominatim's policy, at most 1 request/s, with a "Place search is unavailable right now" message on failure and OSM attribution; "Use my current location"; the browser location is used straight away only if already allowed; default Chișinău), the time (Any time, Happening now, Today, This weekend) and the vibe. "Search as I move the map" (on by default) refetches 400 ms after the map stops; with it off a "Search this area" button appears, and picking a new place always searches. Logged out it uses `GET /v1/public/events` (no people); signed in `GET /v1/events`, plus a "Your hangouts" strip from `GET /v1/me/events`. Shows "Zoom in to see more" when the API truncates, an empty state with "+ Create one", and an error state with Retry.

- **Hangout page (`/e/[id]`)** — one URL for everyone, laid out like an Airbnb listing: big photo (or the vibe colour and emoji) hero, title, vibe and time, then About, Where (a small Leaflet map) and, on desktop, a sticky side card with the time, "N going" and the main button. The server renders the public view from `GET /v1/public/events/:id?k=` (OG/Twitter tags: title, `"<vibe> · <date, time>"` and the photo; never a person; noindex for non-public or `?k=` pages). If the API takes over 3 s or fails, the page renders a skeleton and loads in the browser, with "Couldn't load this hangout. Try again." and Retry if that fails too; a 404 shows "This hangout is private or no longer exists". Logged out it shows no people, a shaded approximate area instead of a pin, the note "Host, who's going and the chat show after you sign in" and **Sign in to join** (sign in in place, then join with the `?k=` token and switch to the full view). Signed in it loads `GET /v1/events/:id?k=` and shows the host, who's going (avatars and handles), the place name, an exact pin or approximate area per `approximate`, **I'm in!** / **Leave**, and **Share** (the native share sheet when there is one, otherwise copies `<origin>/e/<id>` plus `?k=<token>` when the host has the link on, with a "Link copied" toast). Hosts get Edit (`/e/[id]/edit`), Delete behind a confirm (then home), Repeat at a picked date and time (opens the copy) and a Share link on/off switch. API refusals (bans, full, verification) show the API's message verbatim. The server call carries `HANGOUT_SSR_SECRET` and the visitor's IP (Vercel's `x-vercel-forwarded-for`, then `x-real-ip`, then the first `X-Forwarded-For` entry) so the per-IP limit counts the visitor. Signing out, or into another account, drops the signed-in view at once (host, attendees, chat and exact place) and shows the public view again. **Chat** (signed in only): the newest 50 messages through `GET /v1/events/:id/messages` with "Load earlier messages", sending through the API (people who are going; others see "Join to chat"), and new messages live over Supabase Realtime using the visitor's own JWT, so row-level security decides who receives what (the integration probe `realtime.int.test.ts` checks an outsider gets nothing). The page never reads `profiles`; an unseen author is resolved by one debounced refetch.
- **Create and edit (`/create`, `/e/[id]/edit`)** — the app's form with the app's wording and defaults: photo, "What’s happening?" title (≤80), details (≤2000), vibe chips (the shared vibe list, tap again to clear), start and end (start in 1 h, end in 3 h; moving the start keeps the length; "End time must be after the start." blocks posting), where, "Show exact location" (off = approximate, the default) and "Who can see this" (Public, Friends only, Invite only). The location picker is a client-only Leaflet/OSM map with a draggable pin (tap the map to drop it, "Use my location"), Nominatim place search on Enter or the Search button only, and a reverse lookup of the address only when the pin lands. Photos are resized in the browser to a JPEG of at most 1600 px at quality 0.8 (EXIF stripped) and uploaded straight to Storage with the user's session at the `event-photos` bucket root (`<ms>-<8 chars>.jpg`, as the app does); the form sends the public URL. Both pages need sign-in: signed out they open the sign-in dialog and stay put. Edit loads `GET /v1/events/:id` (which now includes `precision` so the switch prefills); a non-host sees "You can only edit your own hangouts." Success opens `/e/<id>` and the submit button stays disabled until it does (no duplicate posts); API refusals show verbatim and re-enable it. Both pages are noindex.
- **You page (`/you`)** — the You tab on phones and the avatar in the header link here (signed out the tab opens the sign-in dialog; the page itself asks for sign-in and calls nothing). Photo: add, change or remove (resized to a JPEG in the browser, uploaded to `avatars/<uid>/avatar.jpg` with upsert, then saved with `PATCH /v1/me` and a `?v=<ms>` cache buster); handle edit with Save ("Saved", or the server's text verbatim with the typed value kept); Your hangouts (links to `/e/<id>`); Blocked users with Unblock; a note that push notifications are on the phone app for now; links to Privacy, Terms, Help & feedback (mailto) and Delete account; Sign out. This replaces the old account sheet.
- **Friends (`/friends`)** — the Friends tab on phones and a Friends link in the header (signed out it opens the sign-in dialog). Add a friend by @handle, accept or decline requests, accept or ignore event invites, and a friends list with an All / Close friends filter. A star on each friend adds or removes them from your close friends ("Add @handle to close friends", toast "@handle can now see your private parties."); the explainer (shown above the list in both views, on web and phone) says nobody is told they're on your list. A star ignores further taps until its request settles. The create form's private option reads "Close friends", with a link to pick some when you have none (on the web it opens `/friends` in a new tab so the unsaved form survives). On a hangout page "Invite friends" shows to a signed-in viewer only when the hangout isn't private or you're the host, and the page shows "N friends here" while it is live and "N friends going" before.
- **End-to-end smoke** (`apps/web/e2e`, `npm run e2e -w @hangout/web`; `profiles.spec.ts` drives profiles and blocking with two users: set a handle on `/you`, become friends, open the profile from `/friends` ("Friends ✓"), block (only Unblock left), the blocked user gets "This profile isn't available.", unblock from the You page; `close-friends.spec.ts` also drives the close-friends loop with three users: a starred friend sees and joins a Close friends hangout and stays in after being unstarred, a plain friend never sees it) — Playwright drives the whole web loop on the local stack: seed a public hangout, find its card logged out (no host shown), open it, sign in with a code read from Mailpit, the queued join completes (Leave), a chat message appears once, then `/create` posts a hangout whose card shows on Discover. It needs the local Supabase (with Realtime) and the web and API dev servers, reuses them if running, and deletes the users it created, including the signed-in visitor and any `e2e-*@example.test` leftovers from earlier crashed runs.
- **API profiles** (`apps/api`, signed-in only): `GET /v1/users/:id` (public profile; a user who blocked the caller is a 404, and for someone the caller blocked it returns no avatar, verified, member-since or mutuals), `PUT` / `DELETE /v1/users/:id/block`, `POST /v1/reports` (the reason is one of the app's report reasons), `PATCH /v1/me` (`{ handle?, avatarUrl? }`; handle errors verbatim, an avatarUrl must be this project's `avatars/<your id>/avatar.jpg` URL with `?v=<digits>`, or null) and `GET /v1/me/blocked`.
- **API hangout writes** (`apps/api`, signed-in only): `POST /v1/events` (create), `PATCH /v1/events/:id` (edit), `DELETE /v1/events/:id`, `POST /v1/events/:id/join` (optional `{ k }` share-link token) and `DELETE /v1/events/:id/join` (leave), `POST /v1/events/:id/duplicate` (`{ startsAt }`), `POST` / `DELETE /v1/events/:id/link` (enable returns `{ token }`, disable revokes it). All go through the same RPCs as the app, so verification, bans, blocks and rate limits still apply and their messages pass through verbatim. A `photoUrl` must be a photo uploaded to this project's `event-photos` bucket.
- **API reads: photo and avatar URLs** — every response (`/v1/public/events`, `/v1/events`, `/v1/me/events`, `/v1/events/:id`, chat messages, `/v1/me`) emits a `photoUrl` only if it is this project's `event-photos` public URL and an `avatarUrl` only if it is this project's `avatars` public URL (the app's `?v=<digits>` cache-buster allowed); anything else comes out as `null`. The shared client schemas also turn an invalid `photoUrl`/`avatarUrl` into `null` instead of failing, so one bad row can't break a list. The public routes' 429 carries `Retry-After` (seconds until the window resets).

## Not yet implemented (roadmap)

- **Google sign-in release keys** — each signing key needs its own Android OAuth client in Google Cloud (debug + EAS release are different). Google config changes take minutes to propagate.
- **Push notifications** (WS6) — all three code slices are done (DB foundation, `send-push` Edge Function, client). Remaining is deployment and device work, none of it code: deploy `send-push` + wire the Database Webhook on `notification_outbox` INSERT, fix the `google-services.json` package mismatch (see below), and verify delivery on a real device.
- **Polish pass** (WS7) — error feedback and failure states ✅ (toasts, server-authored
  messages, Discover empty/error states). Remaining: a visual pass after real-device testing.
- **Distribution** (WS8) — code side done (account deletion, legal screen, EAS profiles, package id). Remaining is running the EAS builds and the Google Play internal-testing setup (needs Expo + Play accounts).
- **iOS testing** — no paid Apple Developer account, so every documented on-device route
  (EAS internal distribution, TestFlight, `eas go`) is closed, and App Store Expo Go stops
  at SDK 54. `codemagic.yaml` builds an unsigned dev client on Codemagic's free macOS tier
  for sideloading with a free Apple ID; `docs/ios-free-sideload.md` is the runbook. Push and
  Google sign-in do not work under that signing — email OTP does.
- Deferred: discovery filters, external event seeding/scrapers, phone/SMS verification,
  an iOS App Store release.

## Backend (Supabase)

Migrations live in `supabase/migrations/` and are applied by pasting them into the Supabase SQL editor. Re-running is safe **only as the full sequence, in order, through the latest file**: many older files `create or replace` RPCs without `security definer`, so re-running any file older than `0026` on its own reverts 0026 and breaks create/join/invite/friend for everyone. If an older file is ever re-run, re-run `0026`, `0027` and then `0028` right after it (see the `migration_0027_ok` and `migration_0028_ok` checks in `LAUNCH-CHECKLIST.md`).

- `0001_foundation` — profiles, events, attendees, RLS, `nearby_events`/`create_event`/`join_event`, hourly cleanup cron.
- `0002_event_location_time` — location name + start time.
- `0003_richer_events` — messages/chat, photos storage, `get_event`, `update_event`.
- `0004_friends` — handles, friendships + friend RPCs, `friends_going`.
- `0005_verification_gating` — `verified`/`banned`/`is_admin`, verification sync trigger, gated create/join, `list_attendees`.
- `0006_location_privacy` — `location_precision`, fuzz functions, `can_see_exact`, viewer-aware reads.
- `0007_safety` — blocks, reports, admin RPCs, block filtering across reads/chat/friends.
- `0008_event_invites` — `event_invites` + invite RPCs.
- `0009_account_deletion` — `delete_my_account()` self-service deletion.
- `0010_my_events` — `my_events()` (events you host or joined) + `leave_event()`.
- `0011_list_blocked` — `list_blocked()` for the manage-blocked screen.
- `0012_avatars` — public `avatars` storage bucket with owner-scoped write policies.
- `0013_public_profile` — `get_public_profile()` relationship- and block-aware profile RPC.
- `0014_friend_activity` — `friend_activity()` feed of friends hosting/joining live events.
- `0015_push_tokens` — device push-token store + `register_push_token`.
- `0016_notification_outbox` — durable notification queue + enqueue triggers (friend request/accept, invite, message).
- `0017_event_visibility` — public/friends/private visibility, `can_access_event` + access-based RLS, visibility on reads and create/edit.
- `0018_event_access_row` — `can_access_event_row(host_id, visibility, id)`; the events SELECT policy now decides from the row's own columns (the by-id lookup broke `INSERT ... RETURNING` in `create_event`).
- `0019_client_errors` — client-side error log (insert-only for users, admin-only reads, 30-day retention) plus the `error_digest()` summary RPC.
- `0020_event_link_access` — `events.link_token` plus `enable_event_link` / `disable_event_link` (host-only) and the `security definer` pair `get_event_by_link` / `join_event_by_link`. Both are revoked from `public` and re-granted to `authenticated` — Postgres grants EXECUTE to PUBLIC by default, so revoking from `anon` alone leaves them open.
- `0021_metrics` — `app_opens` (insert-own, admin-read) + `record_app_open`, `soft_launch_metrics()` for the in-app admin panel and `admin_metrics_for_digest()` for the service-role weekly email.
- `0022_rate_limits` — `check_rate_limit(action, max, window)` wired into `create_event` (10/h) and `join_event` (40/h), an end-after-start guard on create, and `duplicate_event(id, starts_at)` which re-posts your own hangout preserving its duration.
- `0023_claim_notifications` — `claim_notifications()` hands each outbox row to exactly one `send-push` caller (`FOR UPDATE SKIP LOCKED`), with `claimed_at` reservations that expire so a crashed send is retried rather than lost.
- `0024_location_privacy_hardening` — `events` is no longer directly selectable on its sensitive columns (`location`, `link_token`); reads go through definer functions, and the location fuzz uses a per-event secret seed instead of `md5(event_id)`.
- `0025_api_role` — the API's login role `hangout_api` (`login noinherit`, no password in the file), granted `anon` and `authenticated` and `usage` on `public` but no table grants of its own; the API runs each request in a transaction with `set local role anon|authenticated`, so RLS and `auth.uid()` behave as they do for the phone app.
- `0026_write_hardening` — clients can no longer write tables directly where an RPC owns the rules: `profiles` is writable only on `handle` (format checked by a trigger) and `avatar_url`; `events` insert/update, `event_attendees` insert, `event_invites` and `friendships` insert/update go only through their RPCs, which became `security definer`. `invite_friend` now requires the inviter to be able to see the hangout; `reports`, `app_opens` and `blocks` go only through their RPCs; TRUNCATE, TRIGGER and REFERENCES are revoked from `anon`/`authenticated`; banned users can't post messages, invite, accept invites, or send/accept friend requests. The app's remaining direct writes (own event delete, messages, push tokens, client errors, handle/avatar) are unchanged.
- `0027_public_browse` — the logged-out readers for the website: `browse_events(min_lat, min_lng, max_lat, max_lng, from?, to?, vibe?)` (public hangouts whose fuzzed point is in the box, at most 100, ongoing first) and `get_event_public(id, token?)` (public by id; friends/private only with the event's current share-link token). Both always fuzz the point and return no people, no `location_name` and no token; `business` is reserved and always null. They skip ended hangouts, banned hosts and, for a signed-in caller, blocked hosts. Granted to `anon` and `authenticated`. Also revokes `anon` from `nearby_events`, `get_event`, `get_event_by_link`, `my_events` and `list_attendees` — with the public key alone, `nearby_events` used to list public hangouts with their host ids, handles and place names. Requires `0026` (it refuses to run while `authenticated` can still insert into `event_attendees`). Also: `can_access_event` lets an existing attendee in (link joiners keep the attendee list and chat), but never across a block with the host; `invite_friend` keeps the pre-0027 friend/invite check, so attending alone doesn't let you invite; `error_digest` is `service_role` only; and `anon` loses `get_public_profile`, `friend_activity`, the access helpers and the signed-in-only RPCs (`leave_event`, `list_blocked`, `list_friend_requests`, `list_friends`, `list_my_invites`, `remove_friend`, `set_handle`, `unblock_user`).
- `0028_close_friends` — `close_friends(owner_id, friend_id)`: a private list per user, readable only by its owner and written only through `add_close_friend(friend_id)` (accepted friends only, no block; `You can only add friends to close friends`) and `remove_close_friend(friend_id)`; `list_close_friend_ids()` returns the caller's rows whose friendship still stands. Triggers delete the rows both ways when the friendship row is deleted (unfriend, declined request) or a block is inserted, so a re-added friend starts as a plain friend. `can_access_event_row`'s private branch is now: no block with the host, and the caller is a close friend of the host (`is_close_friend_of`) or holds an invite from the host that isn't declined (a guest's invite from before 0028 no longer counts; people who joined keep access through `can_access_event`). `nearby_events` uses that predicate, so close friends and pending/accepted invitees see private hangouts on the map. `invite_friend` raises `Only the host can invite people to a private hangout` for anyone but the host, and inviting someone whose invite was declined turns it back into a pending invite (a new `trg_notify_event_invite_again` trigger queues the invite notification again). No result columns change. Requires `0027` (refuses to run without `browse_events`).

**Operator alerts:** `error-alert` and `metrics-digest` deliver to Telegram, not email (`supabase/functions/_shared/telegram.ts`). These only ever notify the operator, and email demanded a verified sender, a domain, and a provider willing to relay for an individual — none of which exist yet. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as function secrets. Messages over Telegram's 4096-character limit are split on line boundaries. **User-facing mail — sign-in codes above all — is unaffected and still goes through Supabase Auth's own SMTP settings.**

**Push setup:** the Android package is `com.hangout.app`, matching the existing Firebase registration, and `app.json` points `android.googleServicesFile` at `google-services.json`. Because the package changed, the Google **Android** OAuth client has to be re-created in Google Cloud (package + debug SHA-1) or Google sign-in will fail on device; the web client id used by `linkGoogle` is unaffected.

**Setup notes:** custom SMTP is required for verification emails (see the root `README.md`); set `is_admin = true` on your own profile to access the admin Reports screen.

## Design docs

Design specs and per-work-stream plans are kept locally, outside version control.
