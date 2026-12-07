import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertLocalDatabase, LOCAL_IMPORTER_URL, LOCAL_SUPERUSER_URL } from './helpers/local-env';

/*
 * 0029: the event importer's only way into the database is a handful of security-definer
 * functions run as the `hangout_importer` login. These tests call them as that role and use the
 * superuser only to set up sources and inspect or tamper with rows.
 *
 * Every row here belongs to two throwaway sources created per run (a trusted and an untrusted
 * one), so the seeded sources and other suites are never touched; afterAll removes them all.
 */

const HOST_ID = '00000000-0000-4000-a000-00000000e7e1';
const CENTER = { lat: 47.0105, lng: 28.8638 };
/**
 * Where test events go: ~20 km south of the center, inside the 25 km limit but well away from the
 * small areas around the center other suites read at the same time (they compare two reads of
 * the same area, so an event appearing between them would break them).
 */
const SPOT = { lat: 46.8305, lng: 28.8638 };
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

const run = randomBytes(4).toString('hex');
const TRUSTED = `test-trusted-${run}`;
const UNTRUSTED = `test-untrusted-${run}`;
/** Used only by the finish_import_run test, so its expected count is fixed. */
const FINISH = `test-finish-${run}`;
const SOURCES = [TRUSTED, UNTRUSTED, FINISH];

assertLocalDatabase(LOCAL_SUPERUSER_URL);
assertLocalDatabase(LOCAL_IMPORTER_URL);
const su = new Pool({ connectionString: LOCAL_SUPERUSER_URL, max: 2 });
const importer = new Pool({ connectionString: LOCAL_IMPORTER_URL, max: 1 });
/** A second importer connection, for two runs at once. */
const importer2 = new Pool({ connectionString: LOCAL_IMPORTER_URL, max: 1 });

type Input = {
  source?: string;
  id: string;
  title?: string;
  organiser?: string | null;
  url?: string;
  theme?: string;
  lat?: number;
  lng?: number;
  place?: string | null;
  startsIn?: number;
  endsIn?: number | null;
};

/** Times are relative to one instant per run, so the same input always sends the same times. */
const T0 = Date.now();

function args(i: Input): unknown[] {
  const start = new Date(T0 + (i.startsIn ?? 2 * DAY));
  const end = i.endsIn === null ? null : new Date(T0 + (i.endsIn ?? (i.startsIn ?? 2 * DAY) + 2 * HOUR));
  return [
    i.source ?? TRUSTED,
    i.id,
    i.title ?? 'Saturday long run',
    i.organiser === undefined ? 'Founders Running Club' : i.organiser,
    i.url ?? 'https://luma.com/x',
    i.theme ?? 'Sports',
    i.lat ?? SPOT.lat,
    i.lng ?? SPOT.lng,
    i.place === undefined ? 'Parcul Valea Morilor' : i.place,
    start.toISOString(),
    end?.toISOString() ?? null,
  ];
}

const IMPORT_SQL =
  'select public.import_event($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz) as r';

async function importEvent(i: Input, pool: Pool = importer): Promise<string> {
  const { rows } = await pool.query<{ r: string }>(IMPORT_SQL, args(i));
  return rows[0].r;
}

async function row(source: string, id: string) {
  const { rows } = await su.query(
    'select * from public.imported_events where source_id = $1 and external_id = $2',
    [source, id],
  );
  return rows[0] as Record<string, unknown> | undefined;
}

async function event(id: unknown) {
  const { rows } = await su.query(
    `select e.*, ST_Y(e.location::geometry) as lat, ST_X(e.location::geometry) as lng,
            (select count(*)::int from public.event_attendees a where a.event_id = e.id) as attendees
       from public.events e where e.id = $1`,
    [id],
  );
  return rows[0] as Record<string, unknown> | undefined;
}

async function finishRun(source: string, seen: string[], feedSize: number): Promise<number> {
  const { rows } = await importer.query<{ n: number }>(
    'select public.finish_import_run($1, $2::text[], $3::integer) as n',
    [source, seen, feedSize],
  );
  return rows[0].n;
}

beforeAll(async () => {
  await su.query(
    `insert into public.import_sources (id, kind, url, organiser, trusted, default_theme) values
       ($1, 'luma_ics', 'https://example.invalid/trusted.ics', 'Founders Running Club', true, 'Sports'),
       ($2, 'afisha', 'https://example.invalid/sitemap.xml', null, false, 'Chill'),
       ($3, 'afisha', 'https://example.invalid/finish.xml', null, false, 'Chill')`,
    SOURCES,
  );
});

afterAll(async () => {
  await su.query(
    `delete from public.events where id in
       (select event_id from public.imported_events where source_id = any($1::text[]) and event_id is not null)`,
    [SOURCES],
  );
  await su.query('delete from public.imported_events where source_id = any($1::text[])', [SOURCES]);
  await su.query('delete from public.import_listings where source_id = any($1::text[])', [SOURCES]);
  await su.query('delete from public.import_sources where id = any($1::text[])', [SOURCES]);
  await importer.end();
  await importer2.end();
  await su.end();
});

describe('event importer (local Supabase)', () => {
  it('the Hangout host profile exists, verified and not anonymous', async () => {
    const { rows } = await su.query('select handle, verified, is_anonymous from public.profiles where id = $1', [
      HOST_ID,
    ]);
    expect(rows.length).toBe(1);
    expect(['hangout', 'hangoutevents']).toContain(String(rows[0].handle).toLowerCase());
    expect(rows[0].verified).toBe(true);
    expect(rows[0].is_anonymous).toBe(false);
  });

  it('import_sources_list returns the enabled sources only', async () => {
    await su.query('update public.import_sources set enabled = false where id = $1', [UNTRUSTED]);
    try {
      const { rows } = await importer.query('select * from public.import_sources_list()');
      const ids = rows.map((r) => r.id);
      expect(ids).toContain('luma-frc');
      expect(ids).toContain('afisha');
      expect(ids).toContain(TRUSTED);
      expect(ids).not.toContain(UNTRUSTED);
      expect(rows.find((r) => r.id === 'luma-frc')).toEqual({
        id: 'luma-frc',
        kind: 'luma_ics',
        url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-3aH7Cvqdyre9u3j',
        organiser: 'Founders Running Club',
        trusted: true,
        default_theme: 'Sports',
      });
      await expect(importEvent({ source: UNTRUSTED, id: 'disabled' })).rejects.toThrow('Unknown import source');
    } finally {
      await su.query('update public.import_sources set enabled = true where id = $1', [UNTRUSTED]);
    }
    await expect(importEvent({ source: `nope-${run}`, id: 'x' })).rejects.toThrow('Unknown import source');
  });

  it('trusted source: created → public, exact, hosted by the Hangout profile, description "Organised by Founders Running Club. Details and tickets: https://luma.com/x"', async () => {
    expect(await importEvent({ id: 'created', lat: 46.8316784, lng: 28.8695614 })).toBe('created');
    const r = await row(TRUSTED, 'created');
    expect(r?.status).toBe('published');
    const e = await event(r?.event_id);
    expect(e).toBeDefined();
    expect(e).toMatchObject({
      host_id: HOST_ID,
      title: 'Saturday long run',
      description: 'Organised by Founders Running Club. Details and tickets: https://luma.com/x',
      theme: 'Sports',
      visibility: 'public',
      location_precision: 'exact',
      open_to_strangers: true,
      location_name: 'Parcul Valea Morilor',
      photo_url: null,
      attendees: 0,
    });
    expect(e?.lat).toBeCloseTo(46.8316784, 6);
    expect(e?.lng).toBeCloseTo(28.8695614, 6);
  });

  it('a missing end time becomes start + 2 hours', async () => {
    expect(await importEvent({ id: 'no-end', startsIn: DAY, endsIn: null })).toBe('created');
    const e = await event((await row(TRUSTED, 'no-end'))?.event_id);
    expect((e?.ends_at as Date).getTime() - (e?.starts_at as Date).getTime()).toBe(2 * HOUR);
  });

  it('same call again → unchanged; changed title → updated and the event title changes', async () => {
    const first = { id: 'update', startsIn: 3 * DAY };
    expect(await importEvent(first)).toBe('created');
    const before = await row(TRUSTED, 'update');
    expect(await importEvent(first)).toBe('unchanged');
    const after = await row(TRUSTED, 'update');
    expect((after?.last_seen_at as Date).getTime()).toBeGreaterThanOrEqual((before?.last_seen_at as Date).getTime());
    expect(await importEvent({ ...first, title: 'Sunday long run' })).toBe('updated');
    expect((await event(after?.event_id))?.title).toBe('Sunday long run');
    expect((await row(TRUSTED, 'update'))?.event_id).toBe(after?.event_id);
    expect(await importEvent({ ...first, title: 'Sunday long run', place: 'Parcul Dendrariu' })).toBe('updated');
    expect((await event(after?.event_id))?.location_name).toBe('Parcul Dendrariu');
  });

  it('untrusted source → pending, no event; approve_imported_event publishes it', async () => {
    expect(await importEvent({ source: UNTRUSTED, id: 'pending', organiser: null, theme: 'Music' })).toBe('pending');
    const r = await row(UNTRUSTED, 'pending');
    expect(r?.status).toBe('pending');
    expect(r?.event_id).toBeNull();
    expect(await importEvent({ source: UNTRUSTED, id: 'pending', organiser: null, theme: 'Music' })).toBe('pending');
    const { rows } = await su.query<{ id: string }>('select public.approve_imported_event($1, $2) as id', [
      UNTRUSTED,
      'pending',
    ]);
    const published = await row(UNTRUSTED, 'pending');
    expect(published?.status).toBe('published');
    expect(published?.event_id).toBe(rows[0].id);
    expect((await event(rows[0].id))?.host_id).toBe(HOST_ID);
    expect(await importEvent({ source: UNTRUSTED, id: 'pending', organiser: null, theme: 'Music' })).toBe('unchanged');
  });

  it('organiser null → description "Listed on <source label>. Details and tickets: <url>" (the id without a label)', async () => {
    const url = 'https://iticket.md/event/123';
    await su.query('update public.import_sources set label = $2 where id = $1', [TRUSTED, 'iticket.md']);
    try {
      expect(await importEvent({ id: 'listed-copy', organiser: null, url, theme: 'Chill' })).toBe('created');
    } finally {
      await su.query('update public.import_sources set label = null where id = $1', [TRUSTED]);
    }
    const e = await event((await row(TRUSTED, 'listed-copy'))?.event_id);
    expect(e?.description).toBe(`Listed on iticket.md. Details and tickets: ${url}`);

    expect(await importEvent({ id: 'unlabelled-copy', organiser: null, url, theme: 'Chill' })).toBe('created');
    const e2 = await event((await row(TRUSTED, 'unlabelled-copy'))?.event_id);
    expect(e2?.description).toBe(`Listed on ${TRUSTED}. Details and tickets: ${url}`);
  });

  it('starts in 15 days → skipped; already ended → skipped', async () => {
    expect(await importEvent({ id: 'far', startsIn: 15 * DAY })).toBe('skipped');
    expect(await importEvent({ id: 'ended', startsIn: -3 * HOUR, endsIn: -HOUR })).toBe('skipped');
    expect(await row(TRUSTED, 'far')).toBeUndefined();
    expect(await row(TRUSTED, 'ended')).toBeUndefined();
  });

  it('point 30 km away → raises "Invalid imported event"; theme "Party" → raises', async () => {
    // ~30 km north of the center (1° of latitude ≈ 111 km).
    await expect(importEvent({ id: 'far-away', lat: CENTER.lat + 0.27 })).rejects.toThrow('Invalid imported event');
    await expect(importEvent({ id: 'party', theme: 'Party' })).rejects.toThrow('Invalid imported event');
    await expect(importEvent({ id: 'no-title', title: '   ' })).rejects.toThrow('Invalid imported event');
    await expect(importEvent({ id: 'http', url: 'http://luma.com/x' })).rejects.toThrow('Invalid imported event');
    expect(await row(TRUSTED, 'far-away')).toBeUndefined();
    expect(await row(TRUSTED, 'party')).toBeUndefined();
  });

  it('reject_imported_event → event gone, next import of the same id → skipped', async () => {
    expect(await importEvent({ id: 'reject' })).toBe('created');
    const eventId = (await row(TRUSTED, 'reject'))?.event_id;
    await su.query('select public.reject_imported_event($1, $2)', [TRUSTED, 'reject']);
    expect(await event(eventId)).toBeUndefined();
    expect((await row(TRUSTED, 'reject'))?.status).toBe('rejected');
    expect(await importEvent({ id: 'reject' })).toBe('skipped');
    expect(await importEvent({ id: 'reject', title: 'Renamed' })).toBe('skipped');
    expect((await row(TRUSTED, 'reject'))?.event_id).toBeNull();
  });

  it('event deleted by someone else → next import → skipped (not recreated)', async () => {
    expect(await importEvent({ id: 'deleted' })).toBe('created');
    const eventId = (await row(TRUSTED, 'deleted'))?.event_id;
    await su.query('delete from public.events where id = $1', [eventId]);
    const r = await row(TRUSTED, 'deleted');
    expect(r?.status).toBe('published');
    expect(r?.event_id).toBeNull();
    expect(await importEvent({ id: 'deleted' })).toBe('skipped');
    expect((await row(TRUSTED, 'deleted'))?.event_id).toBeNull();
  });

  it('cap: with 150 published imported events, a new trusted one → pending', async () => {
    // Fillers belong to the trusted test source (afterAll removes them) and sit at 0,0, far from
    // any area another suite looks at. They are removed right after this test too.
    const { rows: live } = await su.query<{ n: number }>(
      `select count(*)::int as n from public.imported_events
        where status = 'published' and event_id is not null and ends_at > now()`,
    );
    const fill = Math.max(0, 150 - live[0].n);
    const removeFillers = () =>
      su.query(
        `with gone as (delete from public.imported_events
                        where source_id = $1 and external_id like 'cap-%' returning event_id)
         delete from public.events where id in (select event_id from gone)`,
        [TRUSTED],
      );
    try {
      await su.query(
        `with ev as (
           insert into public.events (host_id, title, description, theme, location, starts_at, ends_at,
                                      visibility, location_precision)
           select $1::uuid, 'cap filler ' || g, '', 'Sports', ST_SetSRID(ST_MakePoint(0, 0), 4326)::geography,
                  now() + interval '1 day', now() + interval '1 day 2 hours', 'public', 'exact'
             from generate_series(1, $2::int) g
           returning id
         )
         insert into public.imported_events (source_id, external_id, status, event_id, title, description, theme,
                                             lat, lng, location_name, starts_at, ends_at, url, last_seen_at)
         select $3, 'cap-' || id, 'published', id, 'cap filler', '', 'Sports', 0, 0, null,
                now() + interval '1 day', now() + interval '1 day 2 hours', 'https://example.invalid', now()
           from ev`,
        [HOST_ID, fill, TRUSTED],
      );
      expect(await importEvent({ id: 'over-cap' })).toBe('pending');
      expect(await row(TRUSTED, 'over-cap')).toMatchObject({ status: 'pending', event_id: null });
      // Still pending on the next run while the cap is full.
      expect(await importEvent({ id: 'over-cap' })).toBe('pending');
      // An approval ignores the cap.
      const { rows: approved } = await su.query<{ id: string }>(
        `select public.approve_imported_event($1, 'over-cap') as id`,
        [TRUSTED],
      );
      expect((await event(approved[0].id))?.host_id).toBe(HOST_ID);
      expect((await row(TRUSTED, 'over-cap'))?.status).toBe('published');
    } finally {
      await removeFillers();
    }
    // With room again, a new trusted event is published straight away.
    expect(await importEvent({ id: 'under-cap' })).toBe('created');
  });

  it('finish_import_run with feed size 0 → 0 and nothing deleted; with ["a"] → deletes unseen future live rows only, keeps started ones and tombstones', async () => {
    const pending = (id: string, extra: Partial<Input> = {}) =>
      importEvent({ source: FINISH, id, organiser: null, ...extra });
    const approve = (id: string) => su.query('select public.approve_imported_event($1, $2)', [FINISH, id]);
    for (const id of ['a', 'b', 'c', 'rej', 'gone']) expect(await pending(id)).toBe('pending');
    expect(await pending('started', { startsIn: -HOUR, endsIn: HOUR })).toBe('pending');
    await approve('b');
    await su.query('select public.reject_imported_event($1, $2)', [FINISH, 'rej']);
    await approve('gone');
    await su.query('delete from public.events where id = $1', [(await row(FINISH, 'gone'))?.event_id]);
    const bEvent = (await row(FINISH, 'b'))?.event_id;
    const countRows = async () =>
      (await su.query('select count(*)::int as n from public.imported_events where source_id = $1', [FINISH])).rows[0]
        .n;
    expect(await countRows()).toBe(6);

    // An empty feed (size 0) touches nothing, whatever seen says.
    expect(await finishRun(FINISH, [], 0)).toBe(0);
    expect(await finishRun(FINISH, ['x'], 0)).toBe(0);
    expect(await countRows()).toBe(6);

    // Unseen and still ahead: b (published, with its event) and c (pending) go. 'a' was seen,
    // 'started' has started, and the tombstones 'rej' (rejected) and 'gone' (event deleted) stay.
    expect(await finishRun(FINISH, ['a'], 3)).toBe(2);
    expect(await countRows()).toBe(4);
    expect(await row(FINISH, 'b')).toBeUndefined();
    expect(await row(FINISH, 'c')).toBeUndefined();
    expect(await event(bEvent)).toBeUndefined();
    for (const id of ['a', 'started', 'rej', 'gone']) expect(await row(FINISH, id)).toBeDefined();

    // So a tombstone that drops out of the feed and comes back is still never re-created.
    expect(await pending('rej')).toBe('skipped');
    expect(await pending('gone')).toBe('skipped');
    expect((await row(FINISH, 'rej'))?.status).toBe('rejected');
    expect((await row(FINISH, 'gone'))?.event_id).toBeNull();

    // A non-empty feed whose every listed event was ruled out (seen = []): 'a', still ahead, goes too.
    await approve('a');
    const aEvent = (await row(FINISH, 'a'))?.event_id;
    expect(aEvent).toBeTruthy();
    expect(await finishRun(FINISH, [], 1)).toBe(1);
    expect(await row(FINISH, 'a')).toBeUndefined();
    expect(await event(aEvent)).toBeUndefined();
    for (const id of ['started', 'rej', 'gone']) expect(await row(FINISH, id)).toBeDefined();
  });

  it('a published or pending event moved out of the window → skipped, its event and row gone; tombstones stay', async () => {
    expect(await importEvent({ id: 'moved' })).toBe('created');
    const eventId = (await row(TRUSTED, 'moved'))?.event_id;
    expect(await importEvent({ id: 'moved', startsIn: 20 * DAY })).toBe('skipped');
    expect(await event(eventId)).toBeUndefined();
    expect(await row(TRUSTED, 'moved')).toBeUndefined();

    expect(await importEvent({ source: UNTRUSTED, id: 'moved-pending', organiser: null })).toBe('pending');
    expect(
      await importEvent({ source: UNTRUSTED, id: 'moved-pending', organiser: null, startsIn: -3 * HOUR, endsIn: -HOUR }),
    ).toBe('skipped');
    expect(await row(UNTRUSTED, 'moved-pending')).toBeUndefined();

    expect(await importEvent({ id: 'moved-rejected' })).toBe('created');
    await su.query('select public.reject_imported_event($1, $2)', [TRUSTED, 'moved-rejected']);
    expect(await importEvent({ id: 'moved-rejected', startsIn: 20 * DAY })).toBe('skipped');
    expect((await row(TRUSTED, 'moved-rejected'))?.status).toBe('rejected');
  });

  it('approve_imported_event raises "This event has already ended" for an ended pending row', async () => {
    expect(await importEvent({ source: UNTRUSTED, id: 'late', organiser: null })).toBe('pending');
    await su.query(
      `update public.imported_events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 minute'
        where source_id = $1 and external_id = 'late'`,
      [UNTRUSTED],
    );
    await expect(su.query('select public.approve_imported_event($1, $2)', [UNTRUSTED, 'late'])).rejects.toThrow(
      'This event has already ended',
    );
    expect(await row(UNTRUSTED, 'late')).toMatchObject({ status: 'pending', event_id: null });
  });

  it('two runs importing the same new event at once → one event: created, then unchanged', async () => {
    const input = { id: 'race', startsIn: 4 * DAY };
    const results = await Promise.all([importEvent(input, importer), importEvent(input, importer2)]);
    expect(results.sort()).toEqual(['created', 'unchanged']);
    const { rows } = await su.query(
      `select count(*)::int as n from public.events
        where host_id = $1 and title = 'Saturday long run' and starts_at = $2::timestamptz`,
      [HOST_ID, new Date(T0 + 4 * DAY).toISOString()],
    );
    expect(rows[0].n).toBe(1);
  });

  it('venue_lookup records an unknown venue, set_venue (owner) fills it, lookup returns the point; > 25 km raises', async () => {
    const key = `test ${run} sala cu orga`;
    const quiet = `test ${run} not recorded`;
    try {
      const lookup = async (k: string, label: string, record: boolean) =>
        (await importer.query('select * from public.venue_lookup($1, $2, $3)', [k, label, record])).rows;
      const stored = async (k: string) =>
        (await su.query('select label, lat, lng from public.import_venues where address_key = $1', [k])).rows;

      // Without record nothing is written.
      expect(await lookup(quiet, 'Quiet hall', false)).toEqual([{ lat: null, lng: null }]);
      expect(await stored(quiet)).toEqual([]);

      // With record an unknown venue is added with no point.
      expect(await lookup(key, 'Sala cu Orgă', true)).toEqual([{ lat: null, lng: null }]);
      expect(await stored(key)).toEqual([{ label: 'Sala cu Orgă', lat: null, lng: null }]);
      // Seen again: label and last_seen_at refreshed, still one row.
      await su.query(`update public.import_venues set last_seen_at = now() - interval '3 days' where address_key = $1`, [key]);
      expect(await lookup(key, 'Sala cu Orgă, str. Mitropolit Varlaam 81', true)).toEqual([{ lat: null, lng: null }]);
      const { rows: seenRows } = await su.query(
        `select label, last_seen_at > now() - interval '1 minute' as fresh from public.import_venues where address_key = $1`,
        [key],
      );
      expect(seenRows).toEqual([{ label: 'Sala cu Orgă, str. Mitropolit Varlaam 81', fresh: true }]);

      // The owner fills it in; the lookup then returns the point.
      await su.query('select public.set_venue($1, $2, $3)', [key, 47.02, 28.83]);
      expect(await lookup(key, 'Sala cu Orgă', true)).toEqual([{ lat: 47.02, lng: 28.83 }]);

      await expect(su.query('select public.set_venue($1, $2, $3)', [key, 47.5, 28.83])).rejects.toThrow(
        'Venue is more than 25 km from Chișinău',
      );
      await expect(su.query('select public.set_venue($1, $2, $3)', [`test ${run} nowhere`, 47.02, 28.83])).rejects.toThrow(
        'Unknown venue',
      );
      expect(await lookup(key, 'Sala cu Orgă', false)).toEqual([{ lat: 47.02, lng: 28.83 }]);
    } finally {
      await su.query('delete from public.import_venues where address_key = any($1::text[])', [[key, quiet]]);
    }
  });

  it('event_sources (0030), as anon: a published import → its source and URL; a pending import, a missing id and a non-imported hangout → absent', async () => {
    await su.query('update public.import_sources set label = $2 where id = $1', [TRUSTED, 'Luma']);
    expect(await importEvent({ id: 'sourced', url: 'https://luma.com/sourced' })).toBe('created');
    const published = (await row(TRUSTED, 'sourced'))?.event_id as string;
    expect(await importEvent({ source: UNTRUSTED, id: 'unsourced', organiser: null })).toBe('pending');
    const { rows: own } = await su.query<{ id: string }>(
      "select id from public.events where host_id <> $1 and visibility = 'public' and ends_at > now() limit 1",
      [HOST_ID],
    );
    const ids = [published, '00000000-0000-4000-a000-000000000000', ...own.map((o) => o.id)];
    const client = await su.connect();
    try {
      await client.query('begin');
      await client.query('set local role anon');
      const { rows } = await client.query('select * from public.event_sources($1::uuid[])', [ids]);
      expect(rows).toEqual([{ event_id: published, source_label: 'Luma', url: 'https://luma.com/sourced' }]);
    } finally {
      await client.query('rollback');
      client.release();
    }
    // A source without a label shows its id.
    await su.query('update public.import_sources set label = null where id = $1', [TRUSTED]);
    const { rows } = await su.query('select source_label from public.event_sources($1::uuid[])', [[published]]);
    expect(rows).toEqual([{ source_label: TRUSTED }]);
  });

  it('listings (0031): list_event adds and refreshes; upcoming_listings shows it as anon until it is published or rejected; out of window → skipped and removed', async () => {
    const LIST_SQL =
      'select public.list_event($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz) as r';
    const at = (ms: number) => new Date(T0 + ms).toISOString();
    const list = async (id: string, title: string, startsIn = 3 * DAY) =>
      (await importer.query<{ r: string }>(LIST_SQL, [
        UNTRUSTED, id, title, `https://afisha.md/ro/events/x/${id}`, 'Music', 'Club Test', at(startsIn), null,
      ])).rows[0].r;
    const visible = async () => {
      const client = await su.connect();
      try {
        await client.query('begin');
        await client.query('set local role anon');
        const { rows } = await client.query<{ external_id: string; title: string; ends_at: Date; source_label: string }>(
          'select * from public.upcoming_listings() where external_id like $1',
          [`l-${run}-%`],
        );
        return rows;
      } finally {
        await client.query('rollback');
        client.release();
      }
    };
    const a = `l-${run}-a`;
    const b = `l-${run}-b`;
    expect(await list(a, 'Concert')).toBe('listed');
    expect(await list(a, 'Concert, new title')).toBe('listed');
    expect(await list(b, 'Play')).toBe('listed');
    const rows = await visible();
    expect(rows.map((r) => [r.external_id, r.title])).toEqual([[a, 'Concert, new title'], [b, 'Play']]);
    expect(rows[0].source_label).toBe(UNTRUSTED); // test sources have no label
    expect(new Date(rows[0].ends_at).getTime() - new Date(T0 + 3 * DAY).getTime()).toBe(2 * HOUR);

    // Its map version waiting for approval: still listed. Published: off the list.
    expect(await importEvent({ source: UNTRUSTED, id: a, organiser: null, theme: 'Music', startsIn: 3 * DAY })).toBe('pending');
    expect((await visible()).map((r) => r.external_id)).toEqual([a, b]);
    await su.query('select public.approve_imported_event($1, $2)', [UNTRUSTED, a]);
    expect((await visible()).map((r) => r.external_id)).toEqual([b]);

    // Rejecting a key that is only a listing hides it and leaves a tombstone; listing it again is skipped.
    await su.query('select public.reject_imported_event($1, $2)', [UNTRUSTED, b]);
    expect(await visible()).toEqual([]);
    expect((await row(UNTRUSTED, b))?.status).toBe('rejected');
    expect(await list(b, 'Play')).toBe('skipped');

    // Moved out of the window → skipped and its listing removed.
    const c = `l-${run}-c`;
    expect(await list(c, 'Later')).toBe('listed');
    expect(await list(c, 'Later', 20 * DAY)).toBe('skipped');
    const { rows: left } = await su.query('select 1 from public.import_listings where external_id = $1', [c]);
    expect(left).toEqual([]);

    // Bad input raises like import_event.
    await expect(
      importer.query(LIST_SQL, [UNTRUSTED, 'bad', 'x', 'http://afisha.md/x', 'Music', null, at(DAY), null]),
    ).rejects.toThrow('Invalid imported event');
  });

  it('finish_import_run (0031) also removes listings the feed no longer has, and leaves them alone for an empty feed', async () => {
    const LIST_SQL =
      'select public.list_event($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz) as r';
    const start = new Date(T0 + 2 * DAY).toISOString();
    for (const id of ['keep', 'drop']) {
      await importer.query(LIST_SQL, [FINISH, id, id, `https://afisha.md/${id}`, 'Chill', null, start, null]);
    }
    const ids = async () =>
      (await su.query<{ external_id: string }>(
        'select external_id from public.import_listings where source_id = $1 order by 1',
        [FINISH],
      )).rows.map((r) => r.external_id);
    await finishRun(FINISH, [], 0);
    expect(await ids()).toEqual(['drop', 'keep']);
    await finishRun(FINISH, ['keep'], 1);
    expect(await ids()).toEqual(['keep']);
  });

  it('place_venue (0032): fills only a venue with no point, never one the owner placed; set_venue marks it owner and can correct an OSM point', async () => {
    const key = `test ${run} osm hall`;
    const PLACE = 'select public.place_venue($1, $2, $3, $4) as placed';
    const stored = async () =>
      (await su.query('select lat, lng, placed_by from public.import_venues where address_key = $1', [key])).rows[0];
    try {
      expect((await importer.query(PLACE, [key, 47.02, 28.83, 'osm:name'])).rows[0].placed).toBe(false); // not in the list
      await importer.query('select * from public.venue_lookup($1, $2, true)', [key, 'OSM hall']);
      expect((await importer.query(PLACE, [key, 47.02, 28.83, 'osm:name'])).rows[0].placed).toBe(true);
      expect(await stored()).toEqual({ lat: 47.02, lng: 28.83, placed_by: 'osm:name' });
      // Already placed: left alone.
      expect((await importer.query(PLACE, [key, 47.03, 28.84, 'osm:address'])).rows[0].placed).toBe(false);
      expect(await stored()).toEqual({ lat: 47.02, lng: 28.83, placed_by: 'osm:name' });
      // The owner corrects it; the importer can't change it back.
      await su.query('select public.set_venue($1, $2, $3)', [key, 47.021, 28.831]);
      expect(await stored()).toEqual({ lat: 47.021, lng: 28.831, placed_by: 'owner' });
      await su.query('update public.import_venues set lat = null, lng = null, placed_by = null where address_key = $1', [key]);
      await su.query('select public.set_venue($1, $2, $3)', [key, 47.021, 28.831]);
      expect((await importer.query(PLACE, [key, 47.03, 28.84, 'osm:name'])).rows[0].placed).toBe(false);
      // Bad input raises.
      for (const bad of [[47.5, 28.83, 'osm:name'], [47.02, 28.83, 'owner'], [null, 28.83, 'osm:name']]) {
        await expect(importer.query(PLACE, [key, ...bad])).rejects.toThrow('Invalid venue point');
      }
      const { rows } = await su.query(
        `select has_function_privilege('anon', 'public.place_venue(text,double precision,double precision,text)', 'execute') as anon,
                has_function_privilege('authenticated', 'public.place_venue(text,double precision,double precision,text)', 'execute') as authed,
                has_function_privilege('hangout_importer', 'public.set_venue(text,double precision,double precision)', 'execute') as importer_set`,
      );
      expect(rows[0]).toEqual({ anon: false, authed: false, importer_set: false });
    } finally {
      await su.query('delete from public.import_venues where address_key = $1', [key]);
    }
  });

  it('importer role cannot select/insert/update/delete events, profiles, imported_events, import_sources; cannot call approve_imported_event or reject_imported_event', async () => {
    const denied = /permission denied/;
    for (const table of ['events', 'profiles', 'imported_events', 'import_sources', 'import_venues', 'import_listings']) {
      await expect(importer.query(`select 1 from public.${table} limit 1`)).rejects.toThrow(denied);
      await expect(importer.query(`delete from public.${table}`)).rejects.toThrow(denied);
    }
    await expect(
      importer.query(`insert into public.import_sources (id, kind, url, trusted, default_theme)
                      values ('evil', 'afisha', 'https://x', true, 'Chill')`),
    ).rejects.toThrow(denied);
    await expect(
      importer.query(`insert into public.imported_events (source_id, external_id, status) values ($1, 'evil', 'published')`, [
        TRUSTED,
      ]),
    ).rejects.toThrow(denied);
    await expect(importer.query(`update public.profiles set verified = true where false`)).rejects.toThrow(denied);
    await expect(importer.query(`update public.import_sources set trusted = true where false`)).rejects.toThrow(denied);
    await expect(importer.query(`update public.events set title = 'x' where false`)).rejects.toThrow(denied);
    await expect(importer.query(`update public.imported_events set status = 'published' where false`)).rejects.toThrow(
      denied,
    );
    await expect(importer.query(`select public.approve_imported_event($1, 'x')`, [TRUSTED])).rejects.toThrow(denied);
    await expect(importer.query(`select public.reject_imported_event($1, 'x')`, [TRUSTED])).rejects.toThrow(denied);
    await expect(importer.query(`select public.set_venue('x', 47.02, 28.83)`)).rejects.toThrow(denied);
    await expect(
      importer.query(`insert into public.import_venues (address_key, label, lat, lng) values ('evil', 'x', 47, 28)`),
    ).rejects.toThrow(denied);
    await expect(importer.query(`update public.import_venues set lat = 47 where false`)).rejects.toThrow(denied);
    // Not a member of anon / authenticated, so it can't borrow the app's grants either.
    await expect(importer.query('set role authenticated')).rejects.toThrow();
    await expect(importer.query('set role anon')).rejects.toThrow();

    const { rows } = await su.query(
      `select r as role, f as fn, has_function_privilege(r, f, 'execute') as ok
         from unnest(array['anon', 'authenticated']) r,
              unnest(array['public.import_sources_list()', 'public.venue_lookup(text,text,boolean)',
                           'public.set_venue(text,double precision,double precision)',
                           'public.import_event(text,text,text,text,text,text,double precision,double precision,text,timestamptz,timestamptz)',
                           'public.finish_import_run(text,text[],integer)',
                           'public.approve_imported_event(text,text)', 'public.reject_imported_event(text,text)',
                           'public.list_event(text,text,text,text,text,text,timestamptz,timestamptz)']) f`,
    );
    expect(rows.filter((r) => r.ok)).toEqual([]);
  });
});
