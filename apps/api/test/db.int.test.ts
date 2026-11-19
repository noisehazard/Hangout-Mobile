import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Claims } from '../src/auth/jwt-verifier';
import { createPool } from '../src/db/db.module';
import { DbService } from '../src/db/db.service';
import { UserError } from '../src/db/pg-errors';
import { assertLocalDatabase, localEnv } from './helpers/local-env';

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
    expect(() => assertLocalDatabase('postgresql://x@db.abc.supabase.co/postgres')).toThrow();
    expect(() => assertLocalDatabase('postgresql://x@127.0.0.1:54322/postgres')).not.toThrow();
    expect(() => assertLocalDatabase('postgresql://x@localhost:54322/postgres')).not.toThrow();
  });
});
