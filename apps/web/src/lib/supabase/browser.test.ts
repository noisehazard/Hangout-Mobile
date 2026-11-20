import { afterEach, describe, expect, it, vi } from 'vitest';

import { getBrowserSupabase } from './browser';

describe('getBrowserSupabase', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('names the missing variable', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    expect(() => getBrowserSupabase()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it('names the anon key when only it is missing', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    expect(() => getBrowserSupabase()).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });
});
