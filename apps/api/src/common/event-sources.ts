import { sql } from 'drizzle-orm';
import { sourceImageUrl, type EventSource } from '@hangout/shared';
import type { CallerTx } from '../db/db.service';

/** image_url arrives with 0039; before it the column is missing and reads as undefined. */
type SourceRow = { event_id: string; source_label: string; url: string | null; image_url?: string | null };

/** Only https links to a listing are passed on; anything else keeps the tag without a link. */
function safeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

/** Where each imported hangout came from, in one query (event_sources, 0030). */
export async function sourcesFor(tx: CallerTx, ids: string[]): Promise<Map<string, EventSource>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const r = await tx.execute(
    sql`select * from public.event_sources(array[${sql.join(
      unique.map((i) => sql`${i}::uuid`),
      sql`, `,
    )}]::uuid[])`,
  );
  return new Map(
    (r.rows as SourceRow[]).map((s) => [
      s.event_id,
      { name: s.source_label, url: safeUrl(s.url), imageUrl: sourceImageUrl(s.image_url) },
    ]),
  );
}

/** The same cards with `source` filled in from `sourcesFor`. */
export async function withSources<T extends { id: string; source: EventSource }>(
  tx: CallerTx,
  cards: T[],
): Promise<T[]> {
  const sources = await sourcesFor(
    tx,
    cards.map((c) => c.id),
  );
  return cards.map((c) => ({ ...c, source: sources.get(c.id) ?? null }));
}
