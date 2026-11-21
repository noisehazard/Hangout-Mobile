import { getBrowserSupabase } from '@/lib/supabase/browser';

export type MessageRow = { id: string; event_id: string; profile_id: string; body: string; created_at: string };

/**
 * Calls `onInsert` for each new chat message in the event, delivered by Supabase Realtime. The socket
 * is authorised with the visitor's own access token, so row-level security decides who receives what.
 * Returns the unsubscribe function (safe to call before the subscription has finished starting).
 */
export function subscribeToMessages(eventId: string, onInsert: (row: MessageRow) => void): () => void {
  const supabase = getBrowserSupabase();
  let stopped = false;
  let channel: ReturnType<typeof supabase.channel> | undefined;

  void supabase.auth.getSession().then(({ data }) => {
    const token = data.session?.access_token;
    if (stopped || !token) return;
    void supabase.realtime.setAuth(token);
    channel = supabase
      .channel(`messages:${eventId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `event_id=eq.${eventId}` },
        (payload) => onInsert(payload.new as MessageRow),
      )
      .subscribe();
  });

  return () => {
    stopped = true;
    if (channel) void supabase.removeChannel(channel);
  };
}
