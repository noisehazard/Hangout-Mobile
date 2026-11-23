import pg from 'pg';

export interface ImportSource {
  id: string;
  kind: string;
  url: string;
  organiser: string | null;
  trusted: boolean;
  default_theme: string;
}

export interface GeocodeHit {
  lat: number | null;
  lng: number | null;
  cached: boolean;
}

export interface ImportEventInput {
  sourceId: string;
  externalId: string;
  title: string;
  organiser: string | null;
  url: string;
  theme: string;
  lat: number;
  lng: number;
  locationName: string | null;
  startsAt: Date;
  endsAt: Date | null;
}

export type ImportStatus = 'created' | 'updated' | 'unchanged' | 'pending' | 'skipped';

export interface ImporterDb {
  sources(): Promise<ImportSource[]>;
  geocodeLookup(key: string): Promise<GeocodeHit>;
  geocodeStore(key: string, lat: number | null, lng: number | null): Promise<void>;
  importEvent(input: ImportEventInput): Promise<string>;
  /** Removes live future rows not in `seen`; a no-op when `feedSize` (ids the feed listed) is 0. */
  finishRun(sourceId: string, seen: string[], feedSize: number): Promise<number>;
}

/** The hangout_importer login: one client per run, parameterised function calls only. */
export class PgImporterDb implements ImporterDb {
  private constructor(private readonly client: pg.Client) {}

  static async connect(connectionString: string): Promise<PgImporterDb> {
    const client = new pg.Client({ connectionString, application_name: 'hangout-event-importer' });
    await client.connect();
    return new PgImporterDb(client);
  }

  async close(): Promise<void> {
    await this.client.end();
  }

  async sources(): Promise<ImportSource[]> {
    const r = await this.client.query<ImportSource>(
      'select id, kind, url, organiser, trusted, default_theme from public.import_sources_list()',
    );
    return r.rows;
  }

  async geocodeLookup(key: string): Promise<GeocodeHit> {
    const r = await this.client.query<GeocodeHit>(
      'select lat, lng, cached from public.geocode_lookup($1::text)',
      [key],
    );
    return r.rows[0] ?? { lat: null, lng: null, cached: false };
  }

  async geocodeStore(key: string, lat: number | null, lng: number | null): Promise<void> {
    await this.client.query(
      'select public.geocode_store($1::text, $2::double precision, $3::double precision)',
      [key, lat, lng],
    );
  }

  async importEvent(e: ImportEventInput): Promise<string> {
    const r = await this.client.query<{ status: string }>(
      `select public.import_event($1::text, $2::text, $3::text, $4::text, $5::text, $6::text,
         $7::double precision, $8::double precision, $9::text, $10::timestamptz, $11::timestamptz) as status`,
      [
        e.sourceId,
        e.externalId,
        e.title,
        e.organiser,
        e.url,
        e.theme,
        e.lat,
        e.lng,
        e.locationName,
        e.startsAt.toISOString(),
        e.endsAt ? e.endsAt.toISOString() : null,
      ],
    );
    return r.rows[0].status;
  }

  async finishRun(sourceId: string, seen: string[], feedSize: number): Promise<number> {
    const r = await this.client.query<{ removed: number }>(
      'select public.finish_import_run($1::text, $2::text[], $3::integer) as removed',
      [sourceId, seen, feedSize],
    );
    return Number(r.rows[0].removed);
  }
}
