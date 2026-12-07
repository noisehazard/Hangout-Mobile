/** How many rows a map cluster's list shows before "N more · Zoom in". */
export const CLUSTER_LIST_MAX = 6;

/**
 * The events of a cluster, soonest first: all of them up to CLUSTER_LIST_MAX, else one fewer plus
 * a count of the rest. Ids no longer in `byId` (the results changed under an open list) drop out.
 */
export function clusterRows<T extends { id: string; startsAt: string }>(
  ids: string[],
  byId: Map<string, T>,
): { rows: T[]; more: number } {
  const all = ids
    .map((id) => byId.get(id))
    .filter((e): e is T => e !== undefined)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (all.length <= CLUSTER_LIST_MAX) return { rows: all, more: 0 };
  const rows = all.slice(0, CLUSTER_LIST_MAX - 1);
  return { rows, more: all.length - rows.length };
}
