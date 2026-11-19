import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/** Lets a route be called without an Authorization header (caller gets anon claims). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
