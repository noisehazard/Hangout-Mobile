import { describe, expect, it } from 'vitest';

import {
  BlockedUserSchema,
  PublicProfileSchema,
  REPORT_REASONS,
  RelationshipSchema,
  ReportInputSchema,
  UpdateMeInputSchema,
} from './profiles';

const ID = '3f2b8c1e-5a4d-4b7e-9c1a-2d3e4f5a6b7c';

describe('profile contracts', () => {
  it('knows the six relationships', () => {
    for (const r of ['self', 'i_blocked', 'friends', 'outgoing', 'incoming', 'none']) {
      expect(RelationshipSchema.safeParse(r).success).toBe(true);
    }
    expect(RelationshipSchema.safeParse('stranger').success).toBe(false);
  });

  it('PublicProfileSchema strips unknown fields and nulls a non-URL avatar', () => {
    const p = PublicProfileSchema.parse({
      id: ID,
      handle: null,
      avatarUrl: 'nope',
      verified: true,
      memberSince: '2026-01-01T00:00:00.000Z',
      mutualFriends: 2,
      relationship: 'none',
      requestId: null,
      extra: 1,
    });
    expect(p).toEqual({
      id: ID,
      handle: null,
      avatarUrl: null,
      verified: true,
      memberSince: '2026-01-01T00:00:00.000Z',
      mutualFriends: 2,
      relationship: 'none',
      requestId: null,
      bio: null,
      hangouts: [],
    });
  });

  it('PublicProfileSchema carries a bio and the hangouts they host', () => {
    const p = PublicProfileSchema.parse({
      id: ID,
      handle: 'ana',
      avatarUrl: null,
      verified: true,
      memberSince: null,
      mutualFriends: 0,
      relationship: 'none',
      requestId: null,
      bio: 'Board games and long walks.',
      hangouts: [
        { id: ID, title: 'Chess in the park', vibe: 'games', startsAt: '2026-12-07T15:00:00.000Z', endsAt: '2026-12-07T17:00:00.000Z', goingCount: 3 },
      ],
    });
    expect(p.bio).toBe('Board games and long walks.');
    expect(p.hangouts).toEqual([
      { id: ID, title: 'Chess in the park', vibe: 'games', startsAt: '2026-12-07T15:00:00.000Z', endsAt: '2026-12-07T17:00:00.000Z', goingCount: 3 },
    ]);
  });

  it('UpdateMeInputSchema takes a bio of up to 160 characters, or null to clear it', () => {
    expect(UpdateMeInputSchema.safeParse({ bio: 'Hi there' }).success).toBe(true);
    expect(UpdateMeInputSchema.safeParse({ bio: null }).success).toBe(true);
    expect(UpdateMeInputSchema.safeParse({ bio: 'x'.repeat(160) }).success).toBe(true);
    const long = UpdateMeInputSchema.safeParse({ bio: 'x'.repeat(161) });
    expect(long.success).toBe(false);
    expect(long.error?.issues[0]?.message).toBe('Bios are at most 160 characters');
  });

  it('BlockedUserSchema is a person', () => {
    expect(BlockedUserSchema.parse({ id: ID, handle: 'a', avatarUrl: null })).toEqual({ id: ID, handle: 'a', avatarUrl: null });
  });

  it('ReportInputSchema accepts the three reasons and user/event targets only', () => {
    expect(REPORT_REASONS).toEqual(['Inappropriate', 'Spam or scam', 'Safety concern']);
    for (const reason of REPORT_REASONS) {
      expect(ReportInputSchema.safeParse({ targetType: 'user', targetId: ID, reason }).success).toBe(true);
    }
    expect(ReportInputSchema.safeParse({ targetType: 'event', targetId: ID, reason: 'Spam or scam' }).success).toBe(true);
    expect(ReportInputSchema.safeParse({ targetType: 'user', targetId: ID, reason: 'Rude' }).success).toBe(false);
    expect(ReportInputSchema.safeParse({ targetType: 'chat', targetId: ID, reason: 'Spam or scam' }).success).toBe(false);
    expect(ReportInputSchema.safeParse({ targetType: 'user', targetId: 'x', reason: 'Spam or scam' }).success).toBe(false);
  });

  it('UpdateMeInputSchema trims the handle and enforces 1-30', () => {
    expect(UpdateMeInputSchema.parse({ handle: '  ana ' })).toEqual({ handle: 'ana' });
    const empty = UpdateMeInputSchema.safeParse({ handle: '   ' });
    expect(empty.success ? '' : empty.error.issues[0]?.message).toBe('Enter a handle');
    const long = UpdateMeInputSchema.safeParse({ handle: 'a'.repeat(31) });
    expect(long.success ? '' : long.error.issues[0]?.message).toBe('Handles are at most 30 characters');
  });

  it('UpdateMeInputSchema needs at least one key and allows a null avatar', () => {
    expect(UpdateMeInputSchema.safeParse({}).success).toBe(false);
    expect(UpdateMeInputSchema.parse({ avatarUrl: null })).toEqual({ avatarUrl: null });
    expect(UpdateMeInputSchema.safeParse({ avatarUrl: 5 }).success).toBe(false);
  });
});
