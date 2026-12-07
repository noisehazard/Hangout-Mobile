import { type NextRequest, NextResponse } from 'next/server';

import { safeNext } from '@/lib/safe-next';
import { getServerSupabase } from '@/lib/supabase/server';

/**
 * Google sends the visitor back here with a one-time `code`. Exchanging it sets the session
 * cookies (a route handler may write cookies), then the visitor returns to the page they were on.
 * A failed or missing code just lands them there signed out.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const next = safeNext(url.searchParams.get('next'));
  if (code) {
    const supabase = await getServerSupabase();
    await supabase.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
