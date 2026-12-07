# Soft-launch plan

How Hangout gets from "works on Daniel's machine" to "15 people in Chișinău use it
every week". Written 2026-11-23. The detailed steps live in `LAUNCH-CHECKLIST.md`
(what is left, with the exact SQL) and `docs/soft-launch-supply-plan.md` (how to
fill the map); this file puts them in order and says who does what.

**[D]** = Daniel (accounts, money, the live dashboard, a phone, decisions).
**[C]** = Claude (code, configs, drafts). **[D+C]** = together.

---

## What "usable" means

A friend gets a link from you, opens it on their phone, signs in with a code from
their email, sees real things happening in Centru this week, joins one, chats, and
shows up. When something goes wrong, you can see it and act on it from `/admin`.
Nobody's data leaks on the way.

Everything below serves that sentence. Anything that doesn't is after launch.

## The big call: website first, Android alongside

The website (`apps/web`) already does everything the app does, needs no install,
and makes share links work. Google Play's production gate for a new personal
account (a closed test with a dozen-plus testers for about two weeks, then a
review) takes a month at best. So:

- **Launch on the website.** It is the front door: share links, the privacy and
  account-deletion URLs Play needs, and the place you moderate from.
- **Hand the Android app to the same group through Play's internal testing track**
  (up to 100 testers you invite by email, no review wait; confirm the current
  rules in Play Console). It runs the same backend, so people can mix.
- **Production on Play comes later**, once the closed-test gate is cleared. It
  doesn't block the soft launch.

Decisions only you can make, needed early:

1. **The domain name.** It goes into every share link, and changing it later
   breaks links already sent. About €10 a year. Until you have one, the site can
   run on a free `vercel.app` address, but don't invite anyone before the domain is
   set.
2. **The public address on the Play listing** (your legal name and an address are
   shown on the listing; a virtual mailbox is common).
3. **The two product questions** (§3).
4. **A launch week.** The plan below takes about three weeks of evenings before
   it.

---

## 1. Make the live database safe (one evening) [D]

This comes first because the live database has known holes today (the URGENT
block in `LAUNCH-CHECKLIST.md` §4): anyone with the public key can make
themselves admin.

- [x] Check whether `0024` is applied (its status is unknown); apply it if not.
- [x] Apply `0026`, then run the "did anyone use it" checks (2026-12-03: nobody is
      admin). **Still to do:** make yourself admin (`update public.profiles set is_admin = true where id = (select id from auth.users where email = '<yours>');`).
- [x] Apply `0027` → `0028` → `0029` (handle pre-check first) → `0030` → `0031` →
      `0032` → `0033` → `0034` → `0035`, each after the last, running the check queries as you go.
- [x] Set `FUNCTION_SECRET`, add the header to both webhooks and both crons, then
      redeploy the three Edge Functions (§4 "Fixed — apply these").
- [x] Storage: `0035` sets the limits and rules; in the dashboard, delete any
      hand-made `event-photos` policy it doesn't replace.
- [ ] Ask Supabase support about `spatial_ref_sys`.
- [x] Auth: put `{{ .Token }}` in the live Magic Link template (done 2026-12-03).
- [ ] Raise the hourly email limit (30/h now) before a busy launch evening.
- [ ] **Send a sign-in code to an Outlook address and a Moldovan provider.** If it
      doesn't land, nobody can sign up. This is still the biggest unknown in the
      project, and it costs five minutes to check.

**Done when:** every check query returns `true`, the admin query lists only you,
and codes arrive at all three kinds of inbox.

## 2. Put the website and API online (2–3 evenings) [D+C]

- [ ] [D] Register the domain. Create Vercel (website) and Render (API) accounts.
- [ ] [D] Decide how code reaches `main`: merge `feat/web-api-foundation` (and
      `feat/web-admin`) into `main` and push. Vercel and Render deploy from it.
- [ ] [C] Write the deploy settings: Vercel project for `apps/web`, a Render
      service from `apps/api/Dockerfile`, and the list of environment variables
      for each (`SUPABASE_URL` identical on both sides, `CORS_ORIGINS`,
      `SSR_FORWARD_SECRET`, `TRUST_PROXY_HOPS`, the `hangout_api` database URL).
- [ ] [C] A keep-alive ping every ~10 minutes (GitHub Actions), so Render's free
      API doesn't fall asleep between visitors.
- [ ] [C] Nightly encrypted backups: `pg_dump` with a read-only role, encrypted
      with `age`, kept as a short-lived Actions artifact. You keep the private key
      offline. **Test a restore once.**
- [ ] [C] Name Vercel and Render in the privacy policy (in the app and on
      `/privacy`), and draft the three missing GDPR parts: legal basis, your
      users' rights, and where the data is stored. [D] reads and approves.
- [ ] [D] Fill in the street line of the operator address.
- [ ] [D] Importer: set the `hangout_importer` password (done 2026-12-03) and the
      `IMPORTER_DATABASE_URL` secret, do a dry run, then let it run daily.
- [ ] [C] Point the app's share links at the domain (`EXPO_PUBLIC_SHARE_HOST`).

**Done when:** `https://<domain>` shows real Chișinău hangouts signed out, you can
sign in, post, join and chat there, `/privacy` and `/delete-account` load with no
login, and `/admin` shows the importer's queue.

## 3. Close the safety gaps people would hit (1–2 evenings) [C, decisions D]

Small, but the kind of thing that ends a soft launch if someone hits it.

- [x] [C] A blocked person can still post in a hangout's chat. Fixed in `0034` (also: they could join a public hangout by id).
- [x] [C] Signed-in visitors still see hangouts from banned hosts. Fixed in `0034`,
      on every signed-in reader.
- [x] [C] Event photos: stored under the uploader's folder, and only the owner can
      write there; both buckets take JPEGs up to 5 MB. Fixed in `0035`.
- [x] [C] The phone map's "live" and "in 12m" labels freeze (Known issues 2).
      Fixed: the map redraws them as the clock moves.
- [ ] [D] Decide: should blocking someone also hide their profile from you?
- [ ] [D] Decide: should unfriending someone remove them from your friends-only
      hangouts?
- [ ] [D] Write down, in two lines, how reports get handled: you check `/admin`
      once a day, and anything about safety gets looked at the same day. Play
      asks for this, and it's also simply the promise you are making to people.

**Done when:** these are fixed, tested and applied live.

## 4. The Android app on real phones (2–3 evenings, overlaps with 2–3) [D+C]

- [ ] [D] Recreate the app's secrets: `.env`, `.env.eas`, `google-services.json`,
      a new Firebase admin key.
- [ ] [D+C] `npx expo run:android` on your own phone. Check what has never run on
      real hardware: push notifications arrive and open the right screen, Google
      sign-in, and the map (it refuses to load if its integrity hash is wrong).
- [ ] [D] Play Console: a personal account ($25), identity verification, the app
      created, and the internal-testing track.
- [ ] [C] The release build: version number, target API level, and removing the
      microphone and "draw over other apps" permissions the app never uses
      (Known issues 4).
- [ ] [D] Upload the first build to internal testing and register the release
      key's SHA-1 as a new Google sign-in client (it differs from the debug one).
- [ ] [D] Start the closed test for production in parallel, if you want the Play
      listing within a couple of months: the tester count and the two weeks only
      start counting once it runs.

**Done when:** you and one friend have the internal-testing build installed, and
a push from one phone arrives on the other.

## 5. Dress rehearsal (one evening, 2–3 friends) [D]

A real hangout with real people who know it's a test. Everyone on their own
phone, some on the website and some on the app:

- sign up with an email code (one Gmail, one Outlook, one local address);
- you post a hangout; they find it on the map and join; everyone chats;
- someone shares the link to a friend who isn't signed in, and that friend joins
  from the link;
- someone reports the hangout; you see it in `/admin` and dismiss it;
- the next morning: the importer ran, the error alert channel is quiet, last
  night's backup exists.

Fix what breaks. **Then launch.**

---

## 6. Launch: weeks 1–8 [D]

Follow `docs/soft-launch-supply-plan.md`. In short:

- **Week 0:** 15 one-to-one messages, spread over the week, each inviting someone
  to one specific hangout. No group blast.
- **Weeks 1–4: you are the supply.** Three fixed slots in Centru (Tue coffee,
  Thu drinks, Sun walk). Post in Hangout first, always. Show up even when nobody
  comes. Never post a fake hangout.
- **Imported events help, but don't replace yours.** Afisha and Luma events keep
  the map from looking empty, but people come back for hangouts with people they
  know. They publish automatically (0037); glance at the map now and then and delete
  anything that isn't a real outing.
- **Weeks 5–8: turn guests into hosts.** Ask in person, once, and help them post
  their first one standing next to them.

**Build during weeks 2–4 [C]: "I'm here" check-in.** A button on the hangout page
for people who joined, shown from 15 minutes before the start until the end. One
foreground location reading per tap; the server checks it is within ~150 m (allowing
for the phone's reported accuracy) and inside the time window, stores only the
check-in time, and never keeps the coordinates. Others see a "Here" badge. No
background location. Hidden for hangouts posted with an approximate location. Same
on the website through the browser's location prompt. Repeat attendance then counts
check-ins instead of joins. It is a social signal, not proof (GPS can be faked).

**Your daily five minutes:** `/admin`: approve or reject waiting events, handle
reports. **Weekly:** the metrics (Telegram digest, or `/admin` → Soft launch).

**The number that matters:** hosts who aren't you. Target 3 by week 8.

**Checkpoints:**

- **End of week 4:** 10+ hangouts hosted and nobody has posted their own? The
  problem isn't the app. Consider making Hangout about joining, with you and a
  small crew as hosts.
- **End of week 8:** still zero other hosts? Stop building features.

## Deliberately after launch

Play production release (unless the closed test is done by then), iOS, the
friends' activity feed on the website, moving the phone app onto the API,
`nearby_events` limits, the `profiles` column narrowing, Realtime catch-up after a
reconnect, `npm audit` clean-up, a second neighbourhood, paid anything.

## Rough calendar

| When | What |
|---|---|
| Week A | §1 live database (one evening), domain and accounts, §3 fixes start |
| Week B | §2 site and API online, §3 done, §4 phone build on your phone |
| Week C | §4 internal testing to friends, §5 dress rehearsal, fixes |
| Week D | Launch week: the 15 messages, first three hangouts |
