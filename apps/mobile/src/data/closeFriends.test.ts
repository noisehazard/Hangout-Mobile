import { supabase } from '@/lib/supabase';

import { addCloseFriend, listCloseFriendIds, listCloseFriendIdsOrEmpty, removeCloseFriend } from './friends';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const rpc = supabase.rpc as unknown as jest.Mock;

beforeEach(() => rpc.mockReset());

describe('close friends data', () => {
  it('addCloseFriend calls add_close_friend with the friend id', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await addCloseFriend('f1');
    expect(rpc).toHaveBeenCalledWith('add_close_friend', { p_friend_id: 'f1' });
  });

  it('removeCloseFriend calls remove_close_friend with the friend id', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await removeCloseFriend('f1');
    expect(rpc).toHaveBeenCalledWith('remove_close_friend', { p_friend_id: 'f1' });
  });

  it('listCloseFriendIds maps rows to ids', async () => {
    rpc.mockResolvedValue({ data: [{ friend_id: 'a' }, { friend_id: 'b' }], error: null });
    await expect(listCloseFriendIds()).resolves.toEqual(['a', 'b']);
    expect(rpc).toHaveBeenCalledWith('list_close_friend_ids');
  });

  it('throws the Supabase error from each function', async () => {
    const err = { message: 'boom' };
    rpc.mockResolvedValue({ data: null, error: err });
    await expect(addCloseFriend('f1')).rejects.toBe(err);
    await expect(removeCloseFriend('f1')).rejects.toBe(err);
    await expect(listCloseFriendIds()).rejects.toBe(err);
  });
});

describe('listCloseFriendIdsOrEmpty', () => {
  it('returns the ids on success', async () => {
    rpc.mockResolvedValue({ data: [{ friend_id: 'a' }], error: null });
    await expect(listCloseFriendIdsOrEmpty()).resolves.toEqual(['a']);
  });

  it('returns no stars instead of throwing when the RPC fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });
    await expect(listCloseFriendIdsOrEmpty()).resolves.toEqual([]);
  });
});
