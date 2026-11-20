/**
 * A user-facing error raised by Postgres (`raise exception '...'`, SQLSTATE P0001).
 * The message is shown to the user verbatim; the error filter maps it to 400 `user_error`.
 */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

type PgLike = { code?: unknown; message?: unknown; cause?: unknown };

/** Finds the underlying pg error (Drizzle wraps it in `DrizzleQueryError.cause`). */
function findPgError(e: unknown): PgLike | undefined {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === 'object' && depth < 5; depth++) {
    const c = cur as PgLike;
    if (typeof c.code === 'string') return c;
    cur = c.cause;
  }
  return undefined;
}

/** The SQLSTATE of the underlying pg error, if there is one. */
export function pgErrorCode(e: unknown): string | undefined {
  return findPgError(e)?.code as string | undefined;
}

/** Turns a P0001 into `UserError`; leaves every other error untouched. */
export function mapPgError(e: unknown): unknown {
  const pg = findPgError(e);
  if (pg?.code === 'P0001' && typeof pg.message === 'string') return new UserError(pg.message);
  return e;
}
