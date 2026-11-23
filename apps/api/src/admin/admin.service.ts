import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  type AdminReport,
  type ImportKey,
  ImportKeySchema,
  type PendingImport,
  type SoftLaunchMetrics,
} from '@hangout/shared';
import type { Claims } from '../auth/jwt-verifier';
import { type CallerTx, DbService } from '../db/db.service';
import { type ImportRow, type MetricsRow, type ReportRow, toMetrics, toPendingImport, toReport } from './admin.mappers';

export const ADMINS_ONLY = 'Admins only';

function parseKey(body: unknown): ImportKey {
  const r = ImportKeySchema.safeParse(body);
  if (!r.success) throw new BadRequestException('Invalid request body');
  return r.data;
}

/**
 * The admin page: reports, soft-launch metrics and imported events waiting for approval.
 * The database functions check is_admin() themselves; the API checks it first too, so a
 * non-admin gets a 403 instead of the functions' "Not authorized" user error.
 */
@Injectable()
export class AdminService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  private asAdmin<T>(claims: Claims, fn: (tx: CallerTx) => Promise<T>): Promise<T> {
    return this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select public.is_admin() as ok`);
      if ((r.rows[0] as { ok: boolean } | undefined)?.ok !== true) throw new ForbiddenException(ADMINS_ONLY);
      return fn(tx);
    });
  }

  reports(claims: Claims): Promise<{ reports: AdminReport[] }> {
    return this.asAdmin(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.admin_list_reports()`);
      return { reports: (r.rows as ReportRow[]).map(toReport) };
    });
  }

  async resolveReport(claims: Claims, id: string): Promise<void> {
    await this.asAdmin(claims, (tx) => tx.execute(sql`select public.admin_resolve_report(${id}::uuid)`));
  }

  async removeEvent(claims: Claims, id: string): Promise<void> {
    await this.asAdmin(claims, (tx) => tx.execute(sql`select public.admin_remove_event(${id}::uuid)`));
  }

  async banUser(claims: Claims, id: string): Promise<void> {
    await this.asAdmin(claims, (tx) => tx.execute(sql`select public.admin_ban_user(${id}::uuid)`));
  }

  metrics(claims: Claims): Promise<{ metrics: SoftLaunchMetrics | null }> {
    return this.asAdmin(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.soft_launch_metrics()`);
      const row = r.rows[0] as MetricsRow | undefined;
      return { metrics: row ? toMetrics(row) : null };
    });
  }

  imports(claims: Claims): Promise<{ imports: PendingImport[] }> {
    return this.asAdmin(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.admin_list_imported()`);
      return { imports: (r.rows as ImportRow[]).map(toPendingImport) };
    });
  }

  approveImport(claims: Claims, body: unknown): Promise<{ id: string }> {
    const key = parseKey(body);
    return this.asAdmin(claims, async (tx) => {
      const r = await tx.execute(sql`select public.admin_approve_imported(${key.sourceId}, ${key.externalId}) as id`);
      return { id: (r.rows[0] as { id: string }).id };
    });
  }

  async rejectImport(claims: Claims, body: unknown): Promise<void> {
    const key = parseKey(body);
    await this.asAdmin(claims, (tx) =>
      tx.execute(sql`select public.admin_reject_imported(${key.sourceId}, ${key.externalId})`),
    );
  }
}
