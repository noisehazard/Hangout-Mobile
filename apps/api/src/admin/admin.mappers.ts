import type { AdminReport, PendingImport, SoftLaunchMetrics } from '@hangout/shared';

type Numeric = number | string | null;
const iso = (v: Date | string) => new Date(v).toISOString();
const num = (v: Numeric): number | null => (v === null ? null : Number(v));

export type ReportRow = {
  id: string;
  target_type: 'event' | 'user';
  target_id: string;
  reason: string;
  reporter_handle: string | null;
  created_at: Date | string;
};

export function toReport(r: ReportRow): AdminReport {
  return {
    id: r.id,
    targetType: r.target_type,
    targetId: r.target_id,
    reason: r.reason,
    reporterHandle: r.reporter_handle,
    createdAt: iso(r.created_at),
  };
}

export type MetricsRow = {
  live_per_day: Numeric;
  opens_with_event_pct: Numeric;
  other_hosts_14d: Numeric;
  repeat_attendance_pct: Numeric;
  joins_per_hangout: Numeric;
  events_14d: Numeric;
  opens_14d: Numeric;
};

/** Postgres numerics arrive as strings; null stays null (no data yet is not zero). */
export function toMetrics(r: MetricsRow): SoftLaunchMetrics {
  return {
    livePerDay: num(r.live_per_day),
    opensWithEventPct: num(r.opens_with_event_pct),
    otherHosts14d: num(r.other_hosts_14d) ?? 0,
    repeatAttendancePct: num(r.repeat_attendance_pct),
    joinsPerHangout: num(r.joins_per_hangout),
    events14d: num(r.events_14d) ?? 0,
    opens14d: num(r.opens_14d) ?? 0,
  };
}

export type ImportRow = {
  source_id: string;
  source_label: string;
  external_id: string;
  title: string | null;
  description: string | null;
  theme: string | null;
  location_name: string | null;
  lat: number;
  lng: number;
  starts_at: Date | string;
  ends_at: Date | string;
  url: string | null;
};

/** https links without credentials only: anything else is dropped rather than shown as a link. */
export function httpsUrl(u: string | null): string | null {
  if (!u) return null;
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function toPendingImport(r: ImportRow): PendingImport {
  return {
    sourceId: r.source_id,
    externalId: r.external_id,
    source: r.source_label,
    title: r.title ?? '(untitled)',
    description: r.description,
    vibe: r.theme,
    locationName: r.location_name,
    lat: Number(r.lat),
    lng: Number(r.lng),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    url: httpsUrl(r.url),
  };
}
