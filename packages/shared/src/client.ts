import type { z } from 'zod';

import { ApiError, ApiErrorBody } from './errors';
import { type Me, MeSchema } from './me';

export type ApiClient = {
  getMe(): Promise<Me>;
  deleteMe(): Promise<void>;
};

export type ApiClientOptions = {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  fetch?: typeof fetch;
};

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const base = opts.baseUrl.replace(/\/+$/, '');

  async function request(method: string, path: string): Promise<Response> {
    const doFetch = opts.fetch ?? fetch;
    const token = await opts.getToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await doFetch(`${base}${path}`, { method, headers });
    if (res.ok) return res;

    let parsed: ApiErrorBody | null = null;
    try {
      const result = ApiErrorBody.safeParse(await res.json());
      if (result.success) parsed = result.data;
    } catch {
      // non-JSON body (e.g. a proxy error page)
    }
    if (parsed) throw new ApiError(parsed.error.code, parsed.error.message, res.status);
    throw new ApiError('internal', `Request failed (${res.status}).`, res.status);
  }

  async function parse<S extends z.ZodType>(res: Response, schema: S): Promise<z.infer<S>> {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new ApiError('internal', 'The server returned an unreadable response.', res.status);
    }
    const result = schema.safeParse(body);
    if (!result.success) {
      throw new ApiError('internal', 'The server returned an unexpected response.', res.status);
    }
    return result.data;
  }

  return {
    async getMe() {
      return parse(await request('GET', '/me'), MeSchema);
    },
    async deleteMe() {
      await request('DELETE', '/me');
    },
  };
}
