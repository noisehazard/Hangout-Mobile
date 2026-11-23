import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import type { AdminReport, PendingImport, SoftLaunchMetrics } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { requireUser, uuidParam } from '../friends/friends.controller';
import { AdminService } from './admin.service';

/** `/v1/admin/*`: signed-in admins only (403 for everyone else). */
@Controller('v1/admin')
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Get('reports')
  reports(@CurrentClaims() claims: Claims): Promise<{ reports: AdminReport[] }> {
    return this.admin.reports(requireUser(claims));
  }

  @Post('reports/:id/resolve')
  @HttpCode(204)
  async resolve(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.admin.resolveReport(requireUser(claims), uuidParam(id));
  }

  @Delete('events/:id')
  @HttpCode(204)
  async removeEvent(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.admin.removeEvent(requireUser(claims), uuidParam(id));
  }

  @Post('users/:id/ban')
  @HttpCode(204)
  async ban(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.admin.banUser(requireUser(claims), uuidParam(id));
  }

  @Get('metrics')
  metrics(@CurrentClaims() claims: Claims): Promise<{ metrics: SoftLaunchMetrics | null }> {
    return this.admin.metrics(requireUser(claims));
  }

  @Get('imports')
  imports(@CurrentClaims() claims: Claims): Promise<{ imports: PendingImport[] }> {
    return this.admin.imports(requireUser(claims));
  }

  @Post('imports/approve')
  approve(@CurrentClaims() claims: Claims, @Body() body: unknown): Promise<{ id: string }> {
    return this.admin.approveImport(requireUser(claims), body);
  }

  @Post('imports/reject')
  @HttpCode(204)
  async reject(@CurrentClaims() claims: Claims, @Body() body: unknown): Promise<void> {
    await this.admin.rejectImport(requireUser(claims), body);
  }
}
