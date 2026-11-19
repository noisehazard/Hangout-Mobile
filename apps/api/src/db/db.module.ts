import { type DynamicModule, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { DB_POOL, DbService } from './db.service';

/** The API's only pool: small, since every request holds a connection for one short transaction. */
export function createPool(databaseUrl: string): Pool {
  return new Pool({ connectionString: databaseUrl, max: 5 });
}

@Module({})
export class DbModule {
  static register(databaseUrl: string): DynamicModule {
    return {
      module: DbModule,
      providers: [{ provide: DB_POOL, useFactory: () => createPool(databaseUrl) }, DbService],
      exports: [DbService],
    };
  }
}
