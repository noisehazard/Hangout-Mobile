import { type DynamicModule, Logger, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { DB_POOL, DbService } from './db.service';

const poolLogger = new Logger('DbPool');

/** The API's only pool: small, since every request holds a connection for one short transaction. */
export function createPool(databaseUrl: string): Pool {
  const pool = new Pool({ connectionString: databaseUrl, max: 5 });
  // An idle client losing its connection (Postgres restart, pg_terminate_backend, pooler
  // recycle) emits 'error' on the pool; without a listener Node would crash. pg-pool drops
  // the broken client and opens a new one on the next checkout.
  pool.on('error', (err) => poolLogger.error(`Idle database client error: ${err.message}`));
  return pool;
}

@Module({})
export class DbModule {
  /** Global: every feature module can inject `DbService` without importing this one. */
  static register(databaseUrl: string): DynamicModule {
    return {
      global: true,
      module: DbModule,
      providers: [{ provide: DB_POOL, useFactory: () => createPool(databaseUrl) }, DbService],
      exports: [DbService],
    };
  }
}
