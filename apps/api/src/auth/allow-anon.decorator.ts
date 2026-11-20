import { SetMetadata } from '@nestjs/common';

export const ALLOW_ANON_KEY = 'allowAnon';
/**
 * Lets a non-public route accept a verified token that carries no user (the anon API key).
 * Without it, the guard rejects such tokens, so handlers can rely on `claims.sub` being set.
 */
export const AllowAnon = () => SetMetadata(ALLOW_ANON_KEY, true);
