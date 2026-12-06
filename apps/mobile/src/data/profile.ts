import { supabase } from '@/lib/supabase';
import {
  PublicProfile,
  PublicProfileRow,
  rowToPublicProfile,
  rowToUserHangout,
  UserHangoutRow,
} from './profileMappers';

export async function getPublicProfile(id: string): Promise<PublicProfile | null> {
  const { data, error } = await supabase.rpc('get_public_profile', { p_id: id });
  if (error) throw error;
  const rows = data as PublicProfileRow[];
  if (rows.length === 0) return null;
  const row = rows[0];
  if (row.relationship === 'i_blocked') return rowToPublicProfile(row);

  const hosted = await supabase.rpc('list_user_hangouts', { p_id: id });
  if (hosted.error) throw hosted.error;
  return rowToPublicProfile(row, (hosted.data as UserHangoutRow[]).map(rowToUserHangout));
}

