import { describe, expect, it } from 'vitest';

import { CLUSTER_LIST_MAX, clusterRows } from './cluster-rows';

const ev = (id: string, hour: number) => ({ id, startsAt: `2026-12-12T${String(hour).padStart(2, '0')}:00:00.000Z` });

describe('clusterRows', () => {
  it('lists a small cluster in full, soonest first', () => {
    const byId = new Map([ev('a', 20), ev('b', 18), ev('c', 19)].map((e) => [e.id, e]));
    const r = clusterRows(['a', 'b', 'c'], byId);
    expect(r.rows.map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(r.more).toBe(0);
  });

  it(`shows ${CLUSTER_LIST_MAX} rows at most, one fewer plus a count when there are more`, () => {
    const all = Array.from({ length: 10 }, (_, i) => ev(`e${i}`, 10 + i));
    const byId = new Map(all.map((e) => [e.id, e]));
    expect(clusterRows(all.slice(0, CLUSTER_LIST_MAX).map((e) => e.id), byId)).toMatchObject({ more: 0 });
    const r = clusterRows(all.map((e) => e.id), byId);
    expect(r.rows).toHaveLength(CLUSTER_LIST_MAX - 1);
    expect(r.more).toBe(10 - (CLUSTER_LIST_MAX - 1));
  });

  it('drops ids that are no longer in the results', () => {
    const byId = new Map([ev('a', 20)].map((e) => [e.id, e]));
    expect(clusterRows(['a', 'gone'], byId).rows.map((e) => e.id)).toEqual(['a']);
    expect(clusterRows(['gone'], byId)).toEqual({ rows: [], more: 0 });
  });
});
