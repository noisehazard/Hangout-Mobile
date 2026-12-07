import pg from 'pg';

export interface ImportSource {
  id: string;
  kind: string;
  url: string;
  organiser: string | null;
  trusted: boolean;
  default_theme: string;
}

export interface VenueHit {
  lat: number | null;
  lng: number | null;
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
  /** A short excerpt of the source's description (text.excerpt), or null. */
  summary: string | null;
  /** The page's share image, an absolute https link, or null. */
  imageUrl: string | null;
}

/** An event kept as a plain listing (shown in the website's list) whether or not it has a point. */
export interface ListEventInput {
  sourceId: string;
  externalId: string;
  title: string;
  url: string;
  theme: string;
  locationName: string | null;
  startsAt: Date;
  endsAt: Date | null;
}

export type ImportStatus = 'created' | 'updated' | 'unchanged' | 'pending' | 'skipped';

export interface ImporterDb {
  sources(): Promise<ImportSource[]>;
  /** The venue's point (nulls when unknown or not filled in yet); with `record`, an unknown venue is added for the owner. */
  venueLookup(key: string, label: string, record: boolean): Promise<VenueHit>;
  importEvent(input: ImportEventInput): Promise<string>;
  /** Gives a venue with no point yet the OpenStreetMap point; false when it already had one. */
  placeVenue(key: string, lat: number, lng: number, how: 'osm:name' | 'osm:address'): Promise<boolean>;
  /** Adds or refreshes a listing: 'listed', or 'skipped' (outside the window, or rejected). */
  listEvent(input: ListEventInput): Promise<string>;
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

  async venueLookup(key: string, label: string, record: boolean): Promise<VenueHit> {
    const r = await this.client.query<VenueHit>(
      'select lat, lng from public.venue_lookup($1::text, $2::text, $3::boolean)',
      [key, label, record],
    );
    return r.rows[0] ?? { lat: null, lng: null };
  }

  async importEvent(e: ImportEventInput): Promise<string> {
    const r = await this.client.query<{ status: string }>(
      `select public.import_event($1::text, $2::text, $3::text, $4::text, $5::text, $6::text,
         $7::double precision, $8::double precision, $9::text, $10::timestamptz, $11::timestamptz,
         $12::text, $13::text) as status`,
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
        e.summary,
        e.imageUrl,
      ],
    );
    return r.rows[0].status;
  }

  async placeVenue(key: string, lat: number, lng: number, how: 'osm:name' | 'osm:address'): Promise<boolean> {
    const r = await this.client.query<{ placed: boolean }>(
      'select public.place_venue($1::text, $2::double precision, $3::double precision, $4::text) as placed',
      [key, lat, lng, how],
    );
    return r.rows[0]?.placed === true;
  }

  async listEvent(e: ListEventInput): Promise<string> {
    const r = await this.client.query<{ status: string }>(
      `select public.list_event($1::text, $2::text, $3::text, $4::text, $5::text, $6::text,
         $7::timestamptz, $8::timestamptz) as status`,
      [
        e.sourceId,
        e.externalId,
        e.title,
        e.url,
        e.theme,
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
