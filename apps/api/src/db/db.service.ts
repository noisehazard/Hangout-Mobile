import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { Claims } from '../auth/jwt-verifier';
import { mapPgError, pgErrorCode } from './pg-errors';

export const DB_POOL = Symbol('DB_POOL');

/** The transaction handle given to `asCaller` callbacks. Nested `tx.transaction()` uses savepoints. */
export type CallerTx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/**
 * `set local role` cannot take a bind parameter, so the statement is picked from this fixed
 * table — no caller-supplied string is ever interpolated into SQL.
 */
const SET_ROLE: Readonly<Record<Claims['role'], string>> = Object.freeze({
  anon: 'set local role anon',
  authenticated: 'set local role authenticated',
});

function setRoleStatement(role: unknown): string {
  if (role !== 'anon' && role !== 'authenticated') throw new Error('Refusing to run a query with an unsupported role');
  return SET_ROLE[role];
}

const logger = new Logger('DbService');

/** SQLSTATE in_failed_sql_transaction: a statement failed earlier and the transaction is dead. */
const IN_FAILED_SQL_TRANSACTION = '25P02';

/** While checked out, pg-pool removes its own error listener, so a dropped connection would crash Node. */
function onClientError(err: Error): void {
  logger.error(`Database client error during a request: ${err.message}`);
}

/**
 * If `fn` caught a database error and resolved anyway, the transaction is aborted and COMMIT
 * would silently roll it back while we report success. One cheap statement tells us.
 */
async function assertNotAborted(tx: CallerTx): Promise<void> {
  try {
    await tx.execute(sql`select 1`);
  } catch (error) {
    if (pgErrorCode(error) === IN_FAILED_SQL_TRANSACTION) {
      throw new Error('transaction aborted: a database error was swallowed', { cause: error });
    }
    throw error;
  }
}

@Injectable()
export class DbService implements OnModuleDestroy {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  /**
   * Runs `fn` in one transaction impersonating the caller: the role and the JWT claims that
   * `auth.uid()` / `auth.role()` read are set transaction-locally, so COMMIT or ROLLBACK
   * discards them before the connection goes back to the pool. If `fn` resolves after a
   * database error it swallowed, this rejects instead of reporting a commit that never happened.
   */
  async asCaller<T>(claims: Claims, fn: (tx: CallerTx) => Promise<T>): Promise<T> {
    const setRole = setRoleStatement(claims.role);
    const claimsJson = JSON.stringify(claims.raw);
    const client = await this.pool.connect();
    client.on('error', onClientError);
    let fnError: { error: unknown } | undefined;
    try {
      const result = await drizzle({ client }).transaction(async (tx) => {
        try {
          await tx.execute(sql.raw(setRole));
          await tx.execute(
            sql`select set_config('request.jwt.claims', ${claimsJson}, true),
                       set_config('request.jwt.claim.sub', ${claims.sub ?? ''}, true),
                       set_config('request.jwt.claim.role', ${claims.role}, true)`,
          );
          const value = await fn(tx);
          await assertNotAborted(tx);
          return value;
        } catch (error) {
          fnError = { error };
          throw error;
        }
      });
      client.removeListener('error', onClientError);
      client.release();
      return result;
    } catch (error) {
      // Drizzle rethrows our error only after a successful ROLLBACK. Anything else (BEGIN,
      // COMMIT or ROLLBACK failed) leaves the connection in an unknown state: destroy it.
      const rolledBack = fnError !== undefined && fnError.error === error;
      client.removeListener('error', onClientError);
      client.release(rolledBack ? undefined : true);
      throw mapPgError(error);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
