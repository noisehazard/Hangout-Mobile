# Launch checklist

What is left before Hangout can go in front of real people, and what is known
broken. Written 2026-09-02. Companion to `FEATURES.md`, which describes what
*exists*; this file tracks what *remains*.

Keep this current the same way `FEATURES.md` is kept current.

---

## Done — do not redo

- `send-push` deployed (`--no-verify-jwt`) with a Database Webhook on
  `notification_outbox` INSERT. Verified end to end: inserting a row stamps
  `sent_at`.
- `error-alert` and `metrics-digest` deployed, delivering to **Telegram**, not
  email. Both paths tested: crash sends, non-fatal is skipped, metrics send.
- Android OAuth client for `com.hangout.app` + debug SHA-1
  `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` exists in Google
  Cloud, named "Hangout Android (debug)".
- `npx expo prebuild -p android --clean` run after the rename. Native project is
  on `com.hangout.app`, `google-services.json` is copied in, FCM default channel
  is `default` (matches `ANDROID_CHANNEL_ID`), deep-link scheme is `hangout`.
- Migrations 0001–0023 all applied. `0024` onward: see §4 and §6 (0024's live
  status is unknown).
- Database Webhook "Alert on client error" on `client_errors` INSERT →
  `error-alert`, verified end to end: a fatal test row produced a Telegram
  alert. Crons `error-digest-daily` and `metrics-digest-weekly` registered and
  active.
- App verified running in Expo Go on the emulator after the rename (onboarding
  renders, `[push] not registering: expo-go` degrades gracefully).

---

## Where we left off (2026-09-02, end of session)

`main` = `faa115d`. Typecheck, lint and 104 tests all clean. Emulator verified
working; the app runs and renders.

**The 7-step post-rename plan was worked through in order. Steps 1-4 and 7 are
done** (see "Done" above). **Steps 5 and 6 were deliberately parked by Daniel**
and are the two entries under "Blocks launch" below:

- **Step 5** = the legal placeholders. Blocked on two decisions only Daniel can
  make: the name to publish under, and the governing law.
- **Step 6** = OTP email deliverability. Not blocked on anything — just not done
  yet. **This is the highest-risk unknown in the whole project.**

**The duplicate-push race is fixed, applied and deployed** (2026-09-03). That
was the last thing fixable without a device.

**Everything that remains needs Daniel**: two strings in `src/lib/contact.ts`, a
Play Console account, two cross-provider email checks, and a phone.

**Then** the remaining work genuinely requires Daniel: a phone, a Play account,
and two strings.

---

## Blocks launch

### 1. OTP email delivery — works, cross-provider check outstanding

**Confirmed working 2026-09-02.** Auth SMTP delivers sign-in codes; the
`535 BadCredentials` that broke the Edge Functions did not affect Supabase Auth,
which holds its own separate SMTP configuration.

Remaining, and cheap:

- [ ] Send a code to **Outlook** and to a **Moldovan provider**. Delivery to the
      sender's own Gmail does not prove either — those are the providers the
      supply plan flags as the weak point, and a personal-Gmail relay is exactly
      what they filter.
- [x] Spam check on the sender's own provider — passed, code landed in the inbox.
- [ ] Raise the Auth hourly email rate limit before a launch evening where 15
      people sign up at once. The default is low.

### 2. Legal placeholders — RESOLVED 2026-09-27

Both decisions are made. Hangout publishes as a **physical person**, and
`src/lib/contact.ts` now ships real values:

```ts
export const OPERATOR = 'Brițchi Daniel';
export const OPERATOR_ADDRESS = 'MD-2004 Chișinău, Moldova';
export const JURISDICTION = 'Moldova';
```

`OPERATOR_ADDRESS` is new: publishing as an individual makes that person the
GDPR data controller, and a controller notice has to carry a postal address.
It renders in the privacy policy intro under You → Privacy & Terms.

**Still open:** the address above has no street line. Google Play's listing
address and the identity-verification documents both need a full one, and the
listing address must match what the policy shows. Fill in the street before
submitting, in `src/lib/contact.ts` and in Play Console together.

**Also still open:** the three GDPR content gaps in section 3d — legal basis,
the user-rights list, and the international-transfer statement. Naming the
controller was the first of the four; the other three are unwritten.

### 3. Play Console

$25 one-off, plus the address requirement above. Not started.

Publishing as a **physical person** (a "Personal" Play developer account) is a
supported, normal route for an app like this. It is cheaper and faster than
registering a company, and it costs three things: your legal name and a
physical address become **public on the store listing**, you personally are the
data controller for GDPR purposes, and you personally carry the liability the
Terms disclaim. Everything below assumes that choice.

#### 3a. Account setup, in order

- [ ] Register a **Personal** account, $25 one-off, non-refundable.
- [ ] Pass **identity verification** - government photo ID plus proof of
      address. A D-U-N-S number is an *organisation* requirement; personal
      accounts do not need one.
- [ ] Decide the **public address**. It is shown to every user on the listing.
      Many solo developers use a registered or virtual mailbox rather than
      their home. Decide before verification, because it has to match the ID
      documents.
- [ ] **Closed testing before production.** New personal accounts must run a
      closed test with a minimum number of testers opted in continuously for a
      minimum period, then apply for production access. Google has changed
      these numbers more than once (it was 20 testers / 14 days, later
      12 / 14) - **read the exact current figures in Play Console before
      planning a launch date.** Whatever they are, this is a multi-week gate
      and it needs that many real Android devices. Recruit testers now, not
      once the build is ready.

#### 3b. The legal documents Google actually requires

**A privacy policy at a public URL is the hard blocker.** The in-app copy in
`src/app/legal.tsx` does not satisfy Google on its own. The URL has to be
publicly reachable with no login, not geoblocked, and not user-editable (a
shared Google Doc with edit rights gets rejected). It goes in Play Console
under App content -> Privacy policy, and it should stay linked in-app too.

**An account-deletion URL is the second hard blocker.** Apps that let users
create accounts must offer both in-app deletion - we have it,
`delete_my_account` - *and* a **web page where deletion can be requested
without installing the app**. That URL is declared in the Data safety form.

**Code status (`apps/web`):** the privacy page (`/privacy`) and the deletion
page (`/delete-account`) are built and verified locally; both URLs are now
blocked only on hosting and a domain (Plan 7). For web deletion to work, the
live Supabase **Magic Link** email template must contain `{{ .Token }}`,
otherwise the email carries only a link and no code to type. The default
template has no code; the local one (`supabase/templates/magic_link.html`)
already sends `{{ .Token }}`, mirroring what live needs.

Both need the website to be hosted (see the "no domain registered" note). Two static pages on a registered domain unblock both. This is now the
longest pole in the launch.

Then, all inside Play Console -> App content:

- [ ] **Data safety form.** Declare every data type Hangout collects: precise
      and approximate location, email, user IDs, photos, in-app messages, and
      crash/diagnostic data. State that it is encrypted in transit and that
      users can request deletion. It has to agree with the privacy policy and
      with what the code actually does - a mismatch is a common rejection.
      Supabase is a processor: that counts as "collected", not "shared".
- [ ] **Content rating questionnaire** (IARC, free). Answer honestly for
      user-generated content, user-to-user messaging and location sharing.
      Expect a teen rating, not "Everyone".
- [ ] **Target audience and content.** 13+, matching the Children clause in
      the policy copy. Do not tick any child age band, or the Families policy
      applies and the bar rises sharply.
- [ ] **App access.** If anything sits behind the OTP login, supply working
      demo credentials. Reviewers reject what they cannot reach.
- [ ] **Ads declaration**: no ads. **Financial features**: none. **Health**:
      none. **Government app**: no. No other special declaration applies.

#### 3c. Policies this app is specifically exposed to

- **User-generated content.** A social app has to ship in-app reporting of
  content *and* users, in-app blocking, a published acceptable-use policy, and
  a real process for acting on reports. Reporting and blocking exist
  (`src/app/event/[id].tsx`, `src/app/user/[id].tsx`), the policy exists in the
  Terms, and `profiles.is_admin` is the enforcement hook. What is written down
  nowhere is the process - how fast reports get looked at, and by whom. Write
  that down before review.
- **Location.** Foreground-only `ACCESS_FINE_LOCATION` needs a prominent
  in-app disclosure shown *before* the system permission prompt, on top of the
  privacy-policy disclosure. We deliberately do **not** request
  `ACCESS_BACKGROUND_LOCATION`, which is what triggers the written declaration
  and video review - keep it that way.
- **Real-world meetings.** The Terms already carry the "meeting people carries
  real-world risk" line. Keep it; it is the right disclosure for this app.

#### 3d. Gaps in the current legal copy

`src/app/legal.tsx` reads well and covers collection, use, sharing, location,
diagnostics, retention, deletion, children and contact. Publishing as a
physical person in Europe makes the policy a GDPR controller notice as well,
and three things are missing:

- [x] **Name the controller.** Done 2026-09-27 - `OPERATOR` plus the new
      `OPERATOR_ADDRESS` render in the policy intro. The street line is still
      missing; see section 2.
- [ ] **Legal basis and user rights.** State the basis for each purpose
      (contract for running the service, legitimate interest for safety and
      diagnostics, consent for location) and list the rights: access,
      rectification, erasure, portability, objection, and complaint to a
      supervisory authority.
- [ ] **International transfers.** Say where Supabase stores the data and, if
      that is outside the EEA, on what transfer mechanism.

Moldova's own data-protection law (Law 133) tracks GDPR closely, so one policy
written to the GDPR standard covers both.

#### 3e. Release-build mechanics

- [ ] Enrol in **Play App Signing**; register the SHA-1 Play shows after the
      first upload as a new Android OAuth client (see "Release build" below).
- [ ] Bump `versionCode` - `android/app/build.gradle` still has
      `versionCode 1`.
- [ ] Confirm the **target API level** meets Play's current minimum for new
      apps. It rises every August. Expo SDK 57 should already be at or above
      it; verify, do not assume.
- [ ] **Audit the release manifest for permissions we never use** (see Known
      issues 4).
- [ ] Store listing assets: 512x512 icon, 1024x500 feature graphic, at least
      two phone screenshots, short description (80 chars), full description,
      category, and a public contact email.

### 4. Security review (2026-09-27)

A full pass over the schema, the RLS policies, the edge functions, storage and
the client. Fixed in code and committed; **none of it is live until migration
`0024` is applied and the functions are redeployed.**

#### URGENT (found 2026-11-20) — apply `0026_write_hardening.sql` now

- [ ] **Apply `0026_write_hardening.sql` on live as soon as possible,
      independent of `0024`.** 0026 does not depend on 0024 (they touch different
      functions), so either order is fine, and re-running the fixed 0024 later is
      harmless. A SQL editor paste runs as one transaction, so if anything in it
      fails, nothing is applied (it fails safe). Until 0026 is live, any signed-in phone, including an anonymous guest,
      can write tables directly with the public anon key and skip every rule:
      make itself **admin** (`profiles.is_admin`), mark itself verified or lift
      its ban, join any hangout and get its exact point (`event_attendees`),
      invite itself into invite-only hangouts (`event_invites`), forge a friendship
      (`friendships` update), or create hangouts while unverified/banned (`events`).
      The app keeps working unchanged (pinned by `apps/api/test/privacy-bypass.int.test.ts`).
- [ ] **After applying, check nobody already used it:**
      `select id, handle from profiles where is_admin;` must list only you;
      also look for unexpected `verified = true` on accounts with no email and
      recent `banned = false` flips.
- [ ] **Not fixable by a migration — ask Supabase support:** PostGIS's
      `public.spatial_ref_sys` is owned by `supabase_admin`, has no RLS, and every
      client can INSERT/UPDATE/DELETE it: signed-in users, and `anon` too (the
      public key alone, no sign-in needed). First confirm it is in `public` on
      live: `select relnamespace::regnamespace from pg_class where relname = 'spatial_ref_sys';`
      (`public` means exposed; `extensions` means it was already moved out of reach). Deleting SRID 4326 would break
      every location query (denial of service, not a data leak). Only the owner can
      `revoke insert, update, delete on public.spatial_ref_sys from anon, authenticated;`.

#### Fixed — apply these to land them

- [ ] **Apply `0024_location_privacy_hardening.sql`.** It closes the two holes
      that made the approximate-location promise untrue:
      - `events` was directly selectable over PostgREST, and the row carries
        `location`. Any signed-in user could read the exact coordinates of
        every event they could see, `location_precision` notwithstanding — the
        fuzzing in `nearby_events`/`get_event` was decoration on a table you
        could just SELECT. `link_token` leaked the same way. Fixed with a
        fail-closed column grant list; `location`, `link_token` and the new
        `fuzz_seed` are no longer granted to clients, and the four readers that
        need the column became `security definer`.
      - The fuzz offset came from `md5(event_id)`, and the event id ships to
        the client in the same row — public arithmetic, so subtract it and you
        have the exact point. Fixed with a per-event `fuzz_seed` that never
        leaves the database.
      - Also caps `client_errors` inserts at 60/hour per account, so one
        account cannot flood the alert channel through the webhook.
- [ ] **Set `FUNCTION_SECRET` and add the header BEFORE redeploying the
      functions**, or push and alerting stop dead. All three run with the
      service role key and were deployed `--no-verify-jwt`, so the open
      internet could call them: `send-push` burns invocations and Expo quota,
      and `error-alert` takes a `record` from the request body and forwards it
      to Telegram — an anonymous caller could write anything into the alert
      channel, as often as it liked. They now require a shared secret.

      ```
      supabase secrets set FUNCTION_SECRET=<generated value>
      ```

      then add `x-hangout-secret: <same value>` to the HTTP headers of both
      Database Webhooks and of the two cron jobs, and only then
      `supabase functions deploy`.
- [x] **`allowBackup` is now false.** It was true, and the Supabase refresh
      token sits in AsyncStorage unencrypted, so app data — session included —
      was extractable over adb backup. Takes effect on the next prebuild.
- [x] **Leaflet is pinned with SRI.** It loads from unpkg into a WebView that
      can post messages back to the app; without integrity hashes a bad CDN
      response runs arbitrary code with access to every event's coordinates.
      **Smoke-test the map on a device before release** — a wrong hash makes
      the map refuse to load, and that could not be verified here.
- [x] **Error messages are redacted before they are logged.** The global
      handler shipped `error.message` straight to `client_errors` and on to
      Telegram; JWTs, bearer tokens, credential query parameters, push tokens
      and email addresses are now stripped first.
- [x] **The privacy policy now discloses the third parties the app contacts.**
      It claimed data went to Supabase and said nothing about map tiles and
      place search going to OpenStreetMap/Nominatim with the user's IP, or
      notification text going to Expo. That understatement is exactly what the
      Data safety form gets rejected for.

#### Still open — needs the dashboard, not the repo

- [x] **`event-photos` rules and both buckets' limits — fixed in `0035`.** The
      bucket and its policies came from `0003` (public read, and any signed-in
      session, anonymous guests included, could upload anything anywhere in it).
      Since `0035`: uploads only into `event-photos/<your user id>/...`, only by
      a verified, non-banned account; no overwrite or delete through the API;
      both `event-photos` and `avatars` take JPEGs only, at most 5 MB. Old
      root-level photos still load. **Phone builds from before this change
      can't upload event photos** (they write to the bucket root): ship the new
      build. On live, also look in the dashboard for any hand-made policy on
      `event-photos` that `0035` doesn't know about, and delete it.
- [ ] **`profiles` is readable in full by every signed-in user**
      (`using (true)`), which includes `is_admin`, `banned` and `verified`.
      Nothing secret, but it hands an attacker the admin list. Narrow it to the
      columns the app actually renders.

#### Looked at and judged acceptable

- `register_push_token` rebinds a token to the caller on conflict, so anyone
  holding another device's Expo token could capture its notifications. Keeping
  it: the rebinding is what lets a second account sign in on the same device,
  RLS stops tokens being read out of the table, and the alternative breaks a
  real flow.
- The map WebView never renders event text into the DOM — markers are built
  from counts and timestamps — so there is no XSS path through event titles.
- Every `SECURITY DEFINER` function sets `search_path = public`, and the
  dangerous RPCs (`claim_notifications`, `admin_metrics_for_digest`,
  `error_digest`) are revoked from `anon` and `authenticated`.
- `soft_launch_metrics` is granted to `authenticated` but gated on
  `is_admin()` inside, so the client-side admin check is not load-bearing.

### 5. Device testing

Nothing in the push client has run on real hardware. Unverified: Expo token
registration, notification delivery, tap-to-open routing, and Google sign-in
(which cannot work in Expo Go — it needs the installed build).

Needs `npx expo run:android` on a real phone. Add the map smoke-test from
section 4 to that run.

### 6. Web + API

- The live web's `NEXT_PUBLIC_SUPABASE_URL` must exactly equal the API's
  `SUPABASE_URL`: the API only accepts avatar URLs on its own project URL, so any
  difference makes avatar saves fail with `That isn't a valid avatar`.
- `0026_write_hardening.sql`: apply now, independent of `0024` (see the §4
  URGENT block). Either order is fine; re-running the fixed 0024 later is
  harmless. A SQL editor paste runs as one transaction, so a failure applies
  nothing.
- Apply `0027_public_browse.sql` on live **after `0024` and `0026`. It requires
  0026: apply it after 0026, never before or without it.** It needs 0024's
  `fuzz_seed` and seed-based fuzz functions, and it relies on 0026 having revoked
  INSERT on `event_attendees` and dropped the "join as self" policy: 0027 lets
  attendees read a hangout's attendee list and chat, so without 0026 any signed-in
  user could insert themselves as an attendee and open every friends-only and
  invite-only hangout. 0027 checks this itself and stops with
  `0027 needs 0026 applied first` (nothing is applied) if `authenticated` can still
  insert into `event_attendees`. It adds the website's logged-out readers and
  revokes `anon` from `nearby_events` / `get_event` / `get_event_by_link` /
  `my_events` / `list_attendees` / `get_public_profile`: until it is live, the
  public anon key alone lists every public hangout in range with its host's id,
  handle and place name. It also makes `error_digest` service_role only, cuts an
  attendee's access when the host blocks them, and keeps `invite_friend` on the
  friend/invite check (attending alone doesn't let you invite).
- **Phone app side effect of 0027:** the app's readers (`nearby_events`,
  `get_event`, `my_events`, `list_attendees`, …) are no longer granted to `anon`.
  The app always has a session (anonymous guests are `authenticated`), but in the
  brief window at a fresh start before the anonymous sign-in finishes, or after a
  sign-out before the new guest session exists, those reads now fail with
  `42501` (permission denied) instead of returning data. The next load after the
  session lands works; if users report a one-off error on first open, this is why.
- Apply `0028_close_friends.sql` on live **after `0027`.** It stops with
  `0028 needs 0027 applied first` (nothing is applied) if `browse_events` is
  missing. It adds the private close-friends list and **widens what `private`
  (shown as "Invite only" today, "Close friends" once the apps update) means**:
  the host's close friends now see private hangouts on their map and can join
  without an invite, and an invitee who declined loses access (the host inviting
  them again makes it a fresh pending invite and notifies them again). Only the
  host can invite to a private hangout now (`Only the host can invite people to
  a private hangout`), and **only invites the host sent open a private hangout**:
  invites a guest sent to a private hangout before 0028 stop granting access
  (anyone who already joined stays in). Installed phone builds that offer guests
  an Invite button on a private hangout will show that error. No RPC's name,
  arguments or result columns change.
- **Re-running migrations:** re-running any migration older than `0028` means
  re-running `0026`, `0027` and then `0028` right after it, in that order (0026
  redefines `invite_friend`, older files redefine the readers and grants 0027
  changes, and 0027 and older redefine `invite_friend`, `nearby_events` and
  `can_access_event_row`, which 0028 changes).
  Then run this check; it must return `true`:

  ```sql
  select
    not has_function_privilege('anon', 'public.nearby_events(float8,float8,int)', 'execute')
    and not has_function_privilege('anon', 'public.get_event(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_event_by_link(uuid,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.my_events()', 'execute')
    and not has_function_privilege('anon', 'public.list_attendees(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_public_profile(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.error_digest(timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.error_digest(timestamptz)', 'execute')
    and has_function_privilege('service_role', 'public.error_digest(timestamptz)', 'execute')
    and pg_get_functiondef('public.can_access_event(uuid)'::regprocedure) like '%event_attendees%is_blocked_with%'
    and pg_get_functiondef('public.invite_friend(uuid,uuid)'::regprocedure) like '%can_access_event_row%'
    as migration_0027_ok;
  ```

  `false` means 0027 was reverted: re-run `0026`, `0027`, then `0028`. Then this
  must also return `true`:

  ```sql
  select
    pg_get_functiondef('public.can_access_event_row(uuid,text,uuid)'::regprocedure) like '%is_close_friend_of%'
    and pg_get_functiondef('public.nearby_events(float8,float8,int)'::regprocedure) like '%can_access_event_row%'
    and pg_get_functiondef('public.invite_friend(uuid,uuid)'::regprocedure) like '%Only the host can invite%'
    and not has_function_privilege('anon', 'public.add_close_friend(uuid)', 'execute')
    and (select relrowsecurity from pg_class where oid = 'public.close_friends'::regclass)
    and not has_table_privilege('authenticated', 'public.close_friends', 'insert')
    as migration_0028_ok;
  ```

  `false` means 0028 was reverted: re-run `0026`, `0027`, then `0028`.
- **Before applying 0029, pre-check the handle:**
  `select id, handle from public.profiles where lower(handle) in ('hangout','hangoutevents');`
  If a real user holds "Hangout", decide by hand first: rename them, or accept
  that the importer's profile becomes "HangoutEvents". If both are taken the
  migration stops with a unique-violation and changes nothing.
- Apply `0029_event_importer.sql` on live **after `0028`.** It stops with
  `0029 needs 0028 applied first` (nothing is applied) if `list_close_friend_ids`
  is missing. It adds the importer tables (`import_sources`, `imported_events`,
  `import_venues`; RLS on, no policies, nothing granted to `anon`/`authenticated`),
  seeds two sources (`luma-frc`, trusted; `afisha`, untrusted), creates the
  **Hangout host** (auth user `00000000-0000-4000-a000-00000000e7e1`,
  `events@hangout.invalid`, no password so nobody can sign in as it; its profile
  takes handle `Hangout`, or `HangoutEvents` if `Hangout` is taken, verified, not
  anonymous) and the `hangout_importer` login role with **no password**. Then:
  1. Set a strong password: `alter role hangout_importer password '<generated>';`
     and store it only in the GitHub Actions secret `IMPORTER_DATABASE_URL`
     (Settings > Secrets and variables > Actions). GitHub-hosted runners have no
     IPv6, and Supabase's direct host `db.<ref>.supabase.co` is IPv6-only without
     the paid add-on, so use the **session pooler only**: host
     `aws-0-<region>.pooler.supabase.com`, port `5432`, user
     `hangout_importer.<project-ref>` (Supabase > Connect). Never the transaction
     pooler (port 6543) and never the direct host. SSL: with the repo's `pg`
     (8.23 / pg-connection-string 2.x), `sslmode=require` means full certificate
     verification and fails without Supabase's CA, so append `?sslmode=no-verify`
     to the URL (encrypted, certificate not verified) for now. Later hardening:
     download the Supabase CA certificate from the dashboard and use
     `sslrootcert=<file>` with `sslmode=verify-full`. The dry run (step 4) then
     confirms the connection. A missing secret makes the workflow fail with a
     clear error instead of passing. Optional: set `IMPORTER_CONTACT_URL` (a repo
     variable named `IMPORTER_CONTACT_URL` under Settings > Secrets and variables > Actions > Variables) to the page the importer
     names in its User-Agent; the default is the public GitHub repo page, which
     works.
  2. Check the role can do nothing but the importer functions; this must return
     `true`:

     ```sql
     select
       not has_table_privilege('hangout_importer', 'public.events', 'select,insert,update,delete')
       and not has_table_privilege('hangout_importer', 'public.profiles', 'select,insert,update,delete')
       and not has_table_privilege('hangout_importer', 'public.imported_events', 'select,insert,update,delete')
       and not has_table_privilege('hangout_importer', 'public.import_sources', 'select,insert,update,delete')
       and not has_table_privilege('hangout_importer', 'public.import_venues', 'select,insert,update,delete')
       and not pg_has_role('hangout_importer', 'authenticated', 'member')
       and has_function_privilege('hangout_importer', 'public.import_event(text,text,text,text,text,text,float8,float8,text,timestamptz,timestamptz)', 'execute')
       and not has_function_privilege('hangout_importer', 'public.approve_imported_event(text,text)', 'execute')
       and not has_function_privilege('hangout_importer', 'public.reject_imported_event(text,text)', 'execute')
       and not has_function_privilege('hangout_importer', 'public.set_venue(text,float8,float8)', 'execute')
       and has_function_privilege('hangout_importer', 'public.venue_lookup(text,text,boolean)', 'execute')
       and not pg_has_role('hangout_importer', 'anon', 'member')
       and not exists (
         select 1
           from unnest(array['anon', 'authenticated']) r,
                unnest(array['public.import_sources_list()', 'public.venue_lookup(text,text,boolean)',
                             'public.set_venue(text,float8,float8)',
                             'public.import_event(text,text,text,text,text,text,float8,float8,text,timestamptz,timestamptz)',
                             'public.finish_import_run(text,text[],integer)',
                             'public.approve_imported_event(text,text)',
                             'public.reject_imported_event(text,text)']) f
          where has_function_privilege(r, f, 'execute'))
       and not has_function_privilege('authenticated', 'public.import_event(text,text,text,text,text,text,float8,float8,text,timestamptz,timestamptz)', 'execute')
       and not has_function_privilege('anon', 'public.set_venue(text,float8,float8)', 'execute')
       as migration_0029_ok;
     ```
  2b. Apply `0030_event_sources.sql` **after `0029`** (it stops with
     `0030 needs 0029 applied first` otherwise). It adds `import_sources.label`
     (`Luma`, `afisha.md`) and `event_sources(uuid[])`, which the API uses to tag
     imported hangouts "From afisha.md" / "From Luma" with a link to the original
     listing. Anon may call it: it returns only the source label and listing URL
     of published imported hangouts that are public and haven't ended. Check:
     `select has_function_privilege('anon', 'public.event_sources(uuid[])', 'execute') and (select count(*) = 0 from public.import_sources where label is null) as migration_0030_ok;`
     A source added later by hand should get a `label`; without one the tag shows its id.
  2c. Apply `0031_event_listings.sql` **after `0030`** (it stops with
     `0031 needs 0030 applied first` otherwise). It keeps afisha events whose venue
     has no coordinates yet as **listings**, shown on the website's Discover page
     under "More events in Chișinău" (title, time, venue, "From afisha.md", a link
     to the afisha page). Listings need no approval; hide one for good with
     `reject_imported_event('afisha', '<id>')`, which now also works on an id that
     is only a listing. See what is listed:
     `select external_id, starts_at, title, location_name from public.import_listings order by starts_at;`
     Check: `select has_function_privilege('anon', 'public.upcoming_listings()', 'execute') and not has_function_privilege('anon', 'public.list_event(text,text,text,text,text,text,timestamptz,timestamptz)', 'execute') as migration_0031_ok;`
     Re-running `0029` by hand means re-running `0030` and `0031` after it (0031
     redefines two of 0029's functions).
  2d. Apply `0032_osm_venues.sql` **after `0031`** (`0032 needs 0031 applied first`
     otherwise). It adds `import_venues.placed_by` and `place_venue(...)`, which
     lets the importer fill a venue that has no point yet with an OpenStreetMap
     point (never one you placed), and makes `set_venue` mark its point as yours.
     Check: `select has_function_privilege('hangout_importer', 'public.place_venue(text,float8,float8,text)', 'execute') and not has_function_privilege('anon', 'public.place_venue(text,float8,float8,text)', 'execute') as migration_0032_ok;`
  2e. Apply `0033_admin_imports.sql` **after `0032`** (`0033 needs 0032 applied first`
     otherwise). It adds `admin_list_imported()`, `admin_approve_imported(...)` and
     `admin_reject_imported(...)`: the same approve/reject, for signed-in admins,
     behind the website's `/admin` page.
     Check: `select has_function_privilege('authenticated', 'public.admin_approve_imported(text,text)', 'execute') and not has_function_privilege('anon', 'public.admin_approve_imported(text,text)', 'execute') as migration_0033_ok;`
  2f. Apply `0034_block_and_ban_access.sql` **after `0033`** (`0034 needs 0033
     applied first` otherwise). Blocks and bans now cut access everywhere: a
     person the host blocked can no longer post in the chat or join a public
     hangout by id, and signed-in readers (Discover, the hangout page, my
     hangouts, share links, friend activity, chat, attendee lists) stop showing
     hangouts whose host is banned. The host still sees their own. It redefines
     `can_access_event_row`, `can_access_event`, `get_event_by_link`, `my_events`,
     `friend_activity` and the "post if joined" chat policy, so **re-running any
     older migration means re-running everything after it, ending with 0034.**
     Check: the `migration_0034_ok` query at the bottom of the file must return `true`.
  2g. Apply `0035_photo_storage_rules.sql` **after `0034`** (`0035 needs 0034
     applied first` otherwise). Event photos go only into the uploader's own
     folder, by verified non-banned accounts; both buckets take JPEGs up to 5 MB
     (see §4 "Still open"). Ship the website and phone builds that upload to
     `<user id>/...` at the same time.
     Check: the `migration_0035_ok` query at the bottom of the file must return `true`.
  3. **Moderating imports.** Easiest: sign in on the website with your admin
     account and open `/admin` (also linked from `/you`): approve or reject each
     waiting event there. Or in the SQL editor, as the owner:
     Since 0037 afisha publishes automatically; only events over the 150-live-hangout (60 before 0038)
     cap (or from a source marked untrusted) wait as `pending`:

     ```sql
     -- What's waiting
     select source_id, external_id, starts_at, title, location_name, url
       from public.imported_events where status = 'pending' order by starts_at;
     -- Publish one (ignores the cap; refuses one that has already ended); returns the new hangout's id
     select public.approve_imported_event('afisha', '<external_id>');
     -- Remove one for good: deletes its hangout if any; the importer skips it from now on
     select public.reject_imported_event('afisha', '<external_id>');
     ```

     A hangout the importer made that someone deletes (host, moderator, cleanup
     job), or a rejected one, is never re-created, even if it drops out of the
     feed and comes back. A pending or published one whose source moves it more
     than 14 days out (or that has ended) is removed with its hangout. To stop a source: `update public.import_sources set
     enabled = false where id = '<id>';`.

     Things to know about imported hangouts: they have no human host. People can
     join and chat, but moderation happens only through reports and admin
     (Daniel). Friend requests to @Hangout stay pending, and chat notifications
     to the host go nowhere. Afisha RO and RU listings of one show can
     occasionally both reach the pending queue; reject the duplicate.
  4. **First run.** GitHub > Actions > **Import events** > Run workflow with
     `dry_run` ticked: it fetches and parses everything and writes nothing; check
     the log (it lists only what would be imported, not updates or removals). Then run it once more with `dry_run` off. After that it runs daily at
     05:00 UTC (`.github/workflows/import-events.yml`). Optional: email Simpals
     (afisha.md's owner) to say what the importer does and ask if they object.
  5. **Afisha venues.** Each run records the venues it meets and looks unknown
     ones up in an OpenStreetMap address book of Chișinău (by venue name, then by
     street address), built weekly from Geofabrik's Moldova extract
     (`npm run osm-index`; the workflow caches it). A clear match gives the venue
     its point (`placed_by` `osm:name` / `osm:address`); an unclear one (two
     places of that name, an address on two stretches of a street) is left for
     you. On the first run 15 of 17 venues were placed this way. afisha events
     there still wait for your approval, so check the venue on the map when you
     approve. Venues still waiting, and the ones OpenStreetMap placed:

     ```sql
     select address_key, label, last_seen_at from public.import_venues where lat is null order by last_seen_at desc;
     select address_key, label, lat, lng, placed_by from public.import_venues where placed_by like 'osm:%' order by label;
     ```

     To fill or correct one: find it in Google Maps, right-click it, click the
     coordinates to copy them, and run
     `select public.set_venue('<address_key>', <lat>, <lng>);` (it refuses a
     point more than 25 km from Chișinău; the importer never overrides it).
     Events at a venue without coordinates stay in the "More events" list and
     are retried on the next daily run. The map already credits OpenStreetMap
     contributors, as the data's licence (ODbL) asks.
- **Before merging the close-friends work: check it by hand on the Android emulator**
  (`npx expo run:android`, two accounts, A and B). Make them friends, then on A: star
  B on the Friends tab (toast `@handle can now see your private parties.`), post a
  `Close friends` hangout, and confirm B sees it on the map and can join with no
  invite and no `Invite friends` button. Unstar B: B, already in, can still open it.
  A plain friend C must not see it. Also check the Close friends filter on the
  Friends tab and the `Pick close friends` link on the create form when A has none.
  The web version of this loop is automated (`apps/web/e2e/close-friends.spec.ts`);
  the phone side has only unit tests.
- Set `TRUST_PROXY_HOPS` on Render: **start with `1` and verify** by logging
  `req.ip` once on Render and checking it is your own IP. A wrong value either
  puts every visitor in one shared bucket (too low: the API sees Render's proxy
  IP) or makes IPs spoofable (too high: the API trusts a client-sent
  X-Forwarded-For entry). `SSR_FORWARD_SECRET` (Render) and `HANGOUT_SSR_SECRET`
  (the website host) must be the same value. The website takes the visitor's IP
  from Vercel's `x-vercel-forwarded-for` / `x-real-ip` first; if it is ever hosted
  somewhere else, re-check which header that host guarantees.
- **Keep-alive ping (go-live item):** Render's free tier sleeps the API after
  idle time, and `/e/[id]` gives up on a slow API after 3 s (it then loads in the
  browser). Point an uptime monitor at `GET /health` every few minutes so first
  visitors don't hit a cold start.
- The live **Magic Link** email template must contain `{{ .Token }}`: the website's
  sign-in dialog and web account deletion both verify a 6-digit code, and without
  it the mail has only a link. Also the **Confirm signup** template, since a new
  visitor's first sign-in creates the account.
- Once a domain exists, set `EXPO_PUBLIC_SHARE_HOST` for the app (it still defaults
  to a placeholder) so shared `/e/<id>` links open the website, and rebuild the app.
- `0024` as originally committed fails on `my_events` (it dropped the `visibility`
  column); use the fixed file. If the original was ever run on live, it would
  have rolled back. Verify with
  `select version from supabase_migrations.schema_migrations order by version;`.
  If migrations were pasted by hand that table may be empty; then check
  `select prosecdef from pg_proc where proname = 'nearby_events';` — `true` means
  0024 is live.
- Confirm `0024` is applied on live before the API goes live (status unknown on
  2026-11-19).
- Apply `0025_api_role.sql` on the live project and set a strong password:
  `alter role hangout_api password '<generated>'` — store it only in Render's
  env.
- The API on Render must connect through the **Supavisor pooler in transaction
  mode** (port 6543), with user `hangout_api.<project-ref>`. Render's free tier has
  no IPv6, and the direct database host is IPv6-only. Transaction mode is
  compatible because every request runs as exactly one transaction (`asCaller`
  uses only `set local` / transaction-local settings).
- [ ] **Before merging:** run `npx expo run:android` from `apps/mobile` once (it
  needs the recreated `google-services.json` and `.env` in `apps/mobile`).
- Deferred to Plan 2: `GET /health/db` is not implemented (plan constraint);
  `/health` does not touch the database.
- Website Discover loads map tiles straight from `tile.openstreetmap.org` and
  place search from Nominatim in the visitor's browser (their IP goes to OSM).
  Fine for launch traffic under both usage policies, but the website's privacy
  text must say so, and heavy traffic needs a tile provider with a key.
- Discover can't cancel an in-flight HTTP request: the shared API client takes no
  `AbortSignal`, so a superseded request still runs (its result is ignored). In
  dev, StrictMode makes the phone list send its first request twice. Add an
  optional `signal` to `browse`/`browsePublic` if the 60/min per-IP limit bites.
- Set `HANGOUT_SSR_SECRET` on Vercel (server-only, not `NEXT_PUBLIC_`) to the
  same value as the API's `SSR_FORWARD_SECRET` on Render. Without it every
  server render of `/e/[id]` counts against Vercel's IP in the API's 60/min
  per-IP limit, so a busy shared link would start failing over to the
  browser-side load.
- `/e/[id]` link previews and the first paint show times in `Europe/Chisinau`
  (`SITE_TIME_ZONE` in `apps/web/src/lib/event-time.ts`); the browser then
  switches to the visitor's own zone. Revisit if hangouts open outside Moldova.

---

## Known issues, priority order

1. ~~**Duplicate push notifications.**~~ **Fixed in code** — migration
   `0023_claim_notifications` adds `claimed_at` plus a `claim_notifications()`
   RPC using `FOR UPDATE SKIP LOCKED`, and `send-push` now claims instead of
   selecting. Claiming is separate from sending, so a crashed invocation retries
   after 5 minutes rather than losing the notification.
   Migration applied and `send-push` redeployed 2026-09-03. Verified the
   deployed function drains through the RPC, including three concurrent
   invocations. **Not yet proven:** the claim semantics under real contention —
   that needs actual queued rows and registered device tokens, so it rides along
   with the device test.
2. ~~**`LeafletMap` has the frozen-clock bug.**~~ Fixed: the WebView page now
   checks every 30 s and redraws the markers when a label ("in 12m", live)
   would change (`LeafletMap.test.ts` runs the page script with a fake clock).
3. **`nearby_events` has no `LIMIT`** and the vibe filter is client-side. Fine at
   soft-launch scale, not beyond it.
4. **The merged Android manifest declares permissions the app never uses.**
   `android/app/src/main/AndroidManifest.xml` carries `RECORD_AUDIO` and
   `SYSTEM_ALERT_WINDOW`, neither of which backs any feature - they arrive with
   the dev-client tooling. Microphone is a sensitive permission that has to be
   justified and declared in Data safety, and "display over other apps" invites
   review scrutiny. Before submitting, dump the **release** merged manifest and
   check whether they survive; if they do, strip them with a
   `tools:node="remove"` entry from a config plugin.

---

## Deferred by decision

- **Kotlin rewrite: rejected** (2026-09-02). ~6,600 lines of client TS would be
  lost; the SQL and Edge Functions are stack-independent. The binding risk is
  supply, not the client language, and Expo OTA updates matter during a soft
  launch. Revisit only if background geofencing becomes core, or the map
  struggles on real mid-range phones.
- **`react-native-maps` swap** — the cheap 10% of that rewrite which recovers
  most of the map-performance argument. The original blocker (Google Maps key
  failing under Expo Go) is gone now that builds are local dev builds.
- Discovery filters, external event seeding, phone/SMS verification, an iOS App
  Store release. iOS *testing* is now possible without paying Apple — an unsigned
  dev client from `codemagic.yaml`, sideloaded with a free Apple ID; see
  `docs/ios-free-sideload.md`. Push and Google sign-in do not work that way, so
  both still have to be verified on Android.

---

## Release build, when it comes

The debug SHA-1 above covers local builds only. A release build signed by EAS or
Play App Signing has a **different** fingerprint and needs its own Android OAuth
client with the same package name. With Play App Signing, register the SHA-1
Play shows you *after* the first upload, not the local one. Expect Google
sign-in to work in dev and fail in the store build until this is done.
