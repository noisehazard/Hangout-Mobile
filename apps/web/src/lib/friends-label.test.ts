import { describe, expect, it } from 'vitest';

import { friendsLabel } from './friends-label';

const NOW = new Date('2030-01-01T18:00:00.000Z');
const START = '2030-01-01T17:00:00.000Z';
const END = '2030-01-01T20:00:00.000Z';
const LATER = '2030-01-02T17:00:00.000Z';

describe('friendsLabel', () => {
  it('is null at zero', () => {
    expect(friendsLabel(0, START, END, NOW)).toBeNull();
  });
  it('says "here" while live', () => {
    expect(friendsLabel(1, START, END, NOW)).toBe('👥 1 friend here');
    expect(friendsLabel(3, START, END, NOW)).toBe('👥 3 friends here');
  });
  it('says "going" before it starts', () => {
    expect(friendsLabel(1, LATER, '2030-01-02T20:00:00.000Z', NOW)).toBe('👥 1 friend going');
    expect(friendsLabel(3, LATER, '2030-01-02T20:00:00.000Z', NOW)).toBe('👥 3 friends going');
  });
  it('treats the start as live and the end as over', () => {
    expect(friendsLabel(2, START, END, new Date(START))).toBe('👥 2 friends here');
    expect(friendsLabel(2, START, END, new Date(END))).toBe('👥 2 friends going');
  });
});
