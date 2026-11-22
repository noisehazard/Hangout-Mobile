/** "👥 3 friends here" while the hangout is live, "going" before it. Null at zero. Pure: no React. */
export function friendsLabel(count: number, startsAt: string, endsAt: string, now: Date = new Date()): string | null {
  if (count <= 0) return null;
  const t = now.getTime();
  const live = Date.parse(startsAt) <= t && t < Date.parse(endsAt);
  return `👥 ${count} friend${count === 1 ? '' : 's'} ${live ? 'here' : 'going'}`;
}
