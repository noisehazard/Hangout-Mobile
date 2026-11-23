import { z } from 'zod';

/** Admin-only data: open reports, soft-launch metrics and imported events waiting for approval. */

const Iso = z.iso.datetime({ offset: true });

export const AdminReportSchema = z.object({
  id: z.string().uuid(),
  targetType: z.enum(['event', 'user']),
  targetId: z.string().uuid(),
  reason: z.string(),
  reporterHandle: z.string().nullable(),
  createdAt: Iso,
});
export type AdminReport = z.infer<typeof AdminReportSchema>;
export const AdminReportListSchema = z.object({ reports: z.array(AdminReportSchema) });

/** null = no data yet, which is not the same as zero. */
export const SoftLaunchMetricsSchema = z.object({
  livePerDay: z.number().nullable(),
  opensWithEventPct: z.number().nullable(),
  otherHosts14d: z.number(),
  repeatAttendancePct: z.number().nullable(),
  joinsPerHangout: z.number().nullable(),
  events14d: z.number(),
  opens14d: z.number(),
});
export type SoftLaunchMetrics = z.infer<typeof SoftLaunchMetricsSchema>;
export const AdminMetricsSchema = z.object({ metrics: SoftLaunchMetricsSchema.nullable() });

export const ImportKeySchema = z.object({
  sourceId: z.string().min(1).max(100),
  externalId: z.string().min(1).max(500),
});
export type ImportKey = z.infer<typeof ImportKeySchema>;

export const PendingImportSchema = ImportKeySchema.extend({
  source: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  vibe: z.string().nullable(),
  locationName: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  startsAt: Iso,
  endsAt: Iso,
  /** The original listing; https only, else null. */
  url: z.string().url().startsWith('https://').nullable().catch(null),
});
export type PendingImport = z.infer<typeof PendingImportSchema>;
export const PendingImportListSchema = z.object({ imports: z.array(PendingImportSchema) });
