import { createApiClient } from '@hangout/shared';

import { getBrowserSupabase } from './supabase/browser';

// The shared client appends bare paths (/me), so the version prefix lives in the base URL.
const apiOrigin = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

export const api = createApiClient({
  baseUrl: `${apiOrigin}/v1`,
  getToken: async () => (await getBrowserSupabase().auth.getSession()).data.session?.access_token ?? null,
});
