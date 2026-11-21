import { describe, expect, it } from 'vitest';

import { timeWindowRange } from './time-window';

const local = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);

describe('timeWindowRange', () => {
  it('any is null/null', () => {
    expect(timeWindowRange('any', local(2026, 11, 18, 15))).toEqual({ from: null, to: null });
  });

  it('now is a zero-width range at now', () => {
    const now = local(2026, 11, 18, 15);
    expect(timeWindowRange('now', now)).toEqual({ from: now.toISOString(), to: now.toISOString() });
  });

  it('today runs to the next local midnight', () => {
    const now = local(2026, 11, 18, 15);
    expect(timeWindowRange('today', now)).toEqual({
      from: now.toISOString(),
      to: local(2026, 11, 19).toISOString(),
    });
  });

  it('weekend from a Wednesday is Saturday 00:00 to Monday 00:00', () => {
    expect(timeWindowRange('weekend', local(2026, 11, 18, 15))).toEqual({
      from: local(2026, 11, 21).toISOString(),
      to: local(2026, 11, 23).toISOString(),
    });
  });

  it('weekend from a Saturday starts now', () => {
    const now = local(2026, 11, 21, 14);
    expect(timeWindowRange('weekend', now)).toEqual({
      from: now.toISOString(),
      to: local(2026, 11, 23).toISOString(),
    });
  });

  it('weekend from a Sunday starts now and ends next day midnight', () => {
    const now = local(2026, 11, 22, 9);
    expect(timeWindowRange('weekend', now)).toEqual({
      from: now.toISOString(),
      to: local(2026, 11, 23).toISOString(),
    });
  });
});
