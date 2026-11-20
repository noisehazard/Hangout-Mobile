import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | undefined;

function requiredEnv(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing environment variable ${name}. Copy apps/web/.env.example to .env.local and fill it in.`);
  return value;
}

/** Cookie-based browser client, shared so every caller sees the same session. */
export function getBrowserSupabase(): SupabaseClient {
  // Literal process.env.NEXT_PUBLIC_* reads are required so Next can inline them into the bundle.
  client ??= createBrowserClient(
    requiredEnv('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL),
    requiredEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  );
  return client;
}
