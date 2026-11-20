import { sql } from 'drizzle-orm';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Claims } from '../src/auth/jwt-verifier';
import { toEnvelope } from '../src/common/http-exception.filter';
import { createPool } from '../src/db/db.module';
import { DbService } from '../src/db/db.service';
import { UserError } from '../src/db/pg-errors';
import { assertLocalDatabase, LOCAL_SUPERUSER_URL, localEnv } from './helpers/local-env';

const env = localEnv();
assertLocalDatabase(env.DATABASE_URL);

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const exp = Math.floor(Date.now() / 1000) + 3600;

function userClaims(sub: string): Claims {
  return {
    sub,
    role: 'authenticated',
    isAnonymous: false,
    raw: { sub, role: 'authenticated', aud: 'authenticated', exp, is_anonymous: false },
  };
}

const anonClaims: Claims = { sub: null, role: 'anon', isAnonymous: false, raw: { role: 'anon', exp } };

type Row = Record<string, unknown>;
const firstRow = (r: { rows: unknown[] }): Row => r.rows[0] as Row;

describe('DbService.asCaller (local Supabase)', () => {
  let db: DbService;
  // A single-connection pool so every request is guaranteed to reuse the same physical connection.
  let singlePool: Pool;
  let singleDb: DbService;

  beforeAll(() => {
    db = new DbService(createPool(env.DATABASE_URL));
    singlePool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });
    singleDb = new DbService(singlePool);
  });

  afterAll(async () => {
    await db.onModuleDestroy();
    await singleDb.onModuleDestroy();
  });

  it("auth.uid() is the caller's sub", async () => {
    const row = await db.asCaller(userClaims(USER_A), async (tx) =>
      firstRow(await tx.execute(sql`select auth.uid() as uid, current_user as cu, auth.role() as r`)),
    );
    expect(row).toEqual({ uid: USER_A, cu: 'authenticated', r: 'authenticated' });
  });

  it('anon caller has null auth.uid() and role anon', async () => {
    const row = await db.asCaller(anonClaims, async (tx) =>
      firstRow(await tx.execute(sql`select auth.uid() as uid, current_user as cu`)),
    );
    expect(row).toEqual({ uid: null, cu: 'anon' });
  });

  it('P0001 surfaces verbatim as UserError', async () => {
    const run = db.asCaller(userClaims(USER_A), (tx) =>
      tx.execute(sql`do $$ begin raise exception 'Verify your email first.'; end $$`),
    );
    await expect(run).rejects.toBeInstanceOf(UserError);
    await expect(
      db.asCaller(userClaims(USER_A), (tx) =>
        tx.execute(sql`do $$ begin raise exception 'Verify your email first.'; end $$`),
      ),
    ).rejects.toThrow(/^Verify your email first\.$/);
  });

  it('rejects when fn swallows a database error, and the connection stays usable', async () => {
    const run = singleDb.asCaller(userClaims(USER_A), async (tx) => {
      try {
        await tx.execute(sql`select 1 / 0`);
      } catch {
        // swallowed: the transaction is now aborted
      }
      return 'looks fine';
    });
    await expect(run).rejects.toThrow(/^transaction aborted: a database error was swallowed$/);
    const caught = await run.catch((e: unknown) => e);
    expect(toEnvelope(caught).status).toBe(500);

    // Rolled back cleanly, so the one pooled connection is reused, not destroyed.
    expect(singlePool.totalCount).toBe(1);
    const row = await singleDb.asCaller(userClaims(USER_B), async (tx) =>
      firstRow(await tx.execute(sql`select auth.uid() as uid`)),
    );
    expect(row.uid).toBe(USER_B);
  });

  it('a database error recovered through a savepoint still commits', async () => {
    const value = await db.asCaller(userClaims(USER_A), async (tx) => {
      await tx
        .transaction(async (sp) => {
          await sp.execute(sql`select 1 / 0`);
        })
        .catch(() => undefined);
      return firstRow(await tx.execute(sql`select 42 as n`)).n;
    });
    expect(value).toBe(42);
  });

  it('does not leak role or claims after a failed request', async () => {
    // Straight on the (single-connection) pool, outside asCaller: must be the bare API login.
    const expectCleanConnection = async () => {
      const direct = await singlePool.query(
        `select current_user as cu,
                nullif(current_setting('request.jwt.claims', true), '') as claims,
                nullif(current_setting('request.jwt.claim.sub', true), '') as claim_sub,
                nullif(current_setting('request.jwt.claim.role', true), '') as claim_role`,
      );
      expect(direct.rows[0]).toEqual({ cu: 'hangout_api', claims: null, claim_sub: null, claim_role: null });
    };

    await expect(
      singleDb.asCaller(userClaims(USER_A), async (tx) => {
        await tx.execute(sql`select 1`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expectCleanConnection();

    for (let i = 0; i < 10; i++) {
      const row = await singleDb.asCaller(anonClaims, async (tx) =>
        firstRow(
          await tx.execute(sql`
            select current_setting('request.jwt.claims', true) as claims,
                   nullif(current_setting('request.jwt.claim.sub', true), '') as claim_sub,
                   auth.uid() as uid,
                   session_user as su,
                   current_user as cu`),
        ),
      );
      expect(JSON.parse(row.claims as string)).toEqual(anonClaims.raw);
      expect(row.claims).not.toContain(USER_A);
      expect(row.claim_sub).toBeNull();
      expect(row.uid).toBeNull();
      expect(row.su).toBe('hangout_api');
      expect(row.cu).toBe('anon');
    }
    await expectCleanConnection();

    // A committed request must not leave anything behind either.
    await singleDb.asCaller(userClaims(USER_A), (tx) => tx.execute(sql`select 1`));
    await expectCleanConnection();
  });

  it('concurrent callers never see each other', async () => {
    const subs = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? USER_A : USER_B));
    const results = await Promise.all(
      subs.map((sub) =>
        db.asCaller(userClaims(sub), async (tx) => {
          await tx.execute(sql`select pg_sleep(0.01)`);
          return firstRow(await tx.execute(sql`select auth.uid() as uid`)).uid;
        }),
      ),
    );
    expect(results).toEqual(subs);
  });

  it('cannot escalate', async () => {
    const pgCode = async (run: Promise<unknown>): Promise<unknown> => {
      try {
        await run;
      } catch (e) {
        for (let cur: unknown = e; cur; cur = (cur as { cause?: unknown }).cause) {
          const code = (cur as { code?: unknown }).code;
          if (typeof code === 'string') return code;
        }
        return 'no pg code';
      }
      return 'resolved';
    };
    // 42501 = insufficient_privilege
    expect(await pgCode(db.asCaller(userClaims(USER_A), (tx) => tx.execute(sql`set role postgres`)))).toBe('42501');
    expect(await pgCode(db.asCaller(anonClaims, (tx) => tx.execute(sql`set role service_role`)))).toBe('42501');
    expect(await pgCode(db.asCaller(anonClaims, (tx) => tx.execute(sql`set role supabase_admin`)))).toBe('42501');
  });

  it('refuses a non-local DATABASE_URL', () => {
    for (const bad of [
      'postgresql://x@db.abc.supabase.co/postgres',
      'postgresql://x@localhost:54322/postgres?host=db.abc.supabase.co',
      'postgresql://x@127.0.0.1:54322/postgres?host=127.0.0.1',
      'postgresql://x@localhost:54322/postgres?hostaddr=203.0.113.7',
      'postgresql://x@localhost:54322/postgres?HOSTADDR=203.0.113.7',
      'postgresql://x@%2Fvar%2Frun%2Fpostgresql/postgres',
      'socket:/var/run/postgresql?db=postgres',
      '/var/run/postgresql postgres',
      'not a url',
    ]) {
      expect(() => assertLocalDatabase(bad), bad).toThrow(/Refusing/);
    }
    expect(() => assertLocalDatabase('postgresql://x@127.0.0.1:54322/postgres')).not.toThrow();
    expect(() => assertLocalDatabase('postgresql://x@localhost:54322/postgres')).not.toThrow();
  });
});

describe('DbService survives dropped connections (local Supabase)', () => {
  let admin: Client;

  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const backendPid = (db: DbService) =>
    db.asCaller(anonClaims, async (tx) => Number(firstRow(await tx.execute(sql`select pg_backend_pid() as pid`)).pid));
  const terminate = async (pid: number) => {
    const r = await admin.query('select pg_terminate_backend($1) as ok', [pid]);
    expect(r.rows[0].ok).toBe(true);
    // Wait until the backend is gone so the client has seen the disconnect.
    for (let i = 0; i < 50; i++) {
      const left = await admin.query('select 1 from pg_stat_activity where pid = $1', [pid]);
      if (left.rowCount === 0) break;
      await delay(20);
    }
    await delay(100);
  };

  beforeAll(async () => {
    assertLocalDatabase(LOCAL_SUPERUSER_URL);
    admin = new Client({ connectionString: LOCAL_SUPERUSER_URL });
    await admin.connect();
  });

  afterAll(async () => {
    await admin.end();
  });

  it('an idle pooled backend being terminated does not crash the process', async () => {
    const pool = createPool(env.DATABASE_URL);
    const db = new DbService(pool);
    try {
      const pid = await backendPid(db);
      expect(pool.idleCount).toBe(1);
      await terminate(pid);
      // pg-pool dropped the broken idle client instead of crashing on the unhandled 'error'.
      expect(pool.idleCount).toBe(0);
      const next = await backendPid(db);
      expect(next).not.toBe(pid);
    } finally {
      await db.onModuleDestroy();
    }
  });

  it('a backend terminated mid-request rejects with a 500-class error and the next request works', async () => {
    const pool = createPool(env.DATABASE_URL);
    const db = new DbService(pool);
    try {
      let reportPid!: (pid: number) => void;
      const pidKnown = new Promise<number>((r) => (reportPid = r));
      let openGate!: () => void;
      const gate = new Promise<void>((r) => (openGate = r));

      const inFlight = db.asCaller(userClaims(USER_A), async (tx) => {
        reportPid(Number(firstRow(await tx.execute(sql`select pg_backend_pid() as pid`)).pid));
        await gate;
        return tx.execute(sql`select auth.uid() as uid`);
      });
      const outcome = inFlight.then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );

      const pid = await pidKnown;
      await terminate(pid);
      openGate();

      const result = await outcome;
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).not.toBeInstanceOf(UserError);
        expect(toEnvelope(result.error).status).toBe(500);
      }
      // The dead client was destroyed, not returned to the pool.
      expect(pool.totalCount).toBe(0);

      const row = await db.asCaller(userClaims(USER_B), async (tx) =>
        firstRow(await tx.execute(sql`select auth.uid() as uid, pg_backend_pid() as pid`)),
      );
      expect(row.uid).toBe(USER_B);
      expect(Number(row.pid)).not.toBe(pid);
    } finally {
      await db.onModuleDestroy();
    }
  });
});
