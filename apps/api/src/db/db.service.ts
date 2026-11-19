import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { Claims } from '../auth/jwt-verifier';
import { mapPgError } from './pg-errors';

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

/** While checked out, pg-pool removes its own error listener, so a dropped connection would crash Node. */
function onClientError(err: Error): void {
  logger.error(`Database client error during a request: ${err.message}`);
}

@Injectable()
export class DbService implements OnModuleDestroy {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  /**
   * Runs `fn` in one transaction impersonating the caller: the role and the JWT claims that
   * `auth.uid()` / `auth.role()` read are set transaction-locally, so COMMIT or ROLLBACK
   * discards them before the connection goes back to the pool.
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
          return await fn(tx);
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
