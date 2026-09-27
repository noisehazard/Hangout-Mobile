import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { rejectUnauthorised } from '../_shared/auth.ts';
import { sendAlert } from '../_shared/telegram.ts';
import { formatMetricsMail, type MetricsRow } from './format.ts';

Deno.serve(async (req) => {
  const unauthorised = rejectUnauthorised(req);
  if (unauthorised) return unauthorised;

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { data, error } = await supabase.rpc('admin_metrics_for_digest');
  if (error) return json({ error: error.message }, 500);

  const rows = (data ?? []) as MetricsRow[];
  if (!rows.length) return json({ sent: 'nothing', reason: 'no metrics row' });

  try {
    await sendAlert(formatMetricsMail(rows[0]));
  } catch (e) {
    // Surface the delivery failure in the response body. Without this the
    // runtime turns it into a bare 500 and the reason is only visible in the
    // dashboard logs. The message carries Telegram's status and description,
    // never the bot token.
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
  return json({ sent: 'metrics' });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
