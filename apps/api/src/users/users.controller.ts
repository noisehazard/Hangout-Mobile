import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import type { PublicProfile } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { requireUser, uuidParam } from '../friends/friends.controller';
import { UsersService } from './users.service';

/** Public profiles, block/unblock and reports. All of it needs a signed-in user. */
@Controller('v1')
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get('users/:id')
  profile(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<PublicProfile> {
    return this.users.profile(requireUser(claims), uuidParam(id));
  }

  @Put('users/:id/block')
  @HttpCode(204)
  async block(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.users.setBlocked(requireUser(claims), uuidParam(id), true);
  }

  @Delete('users/:id/block')
  @HttpCode(204)
  async unblock(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.users.setBlocked(requireUser(claims), uuidParam(id), false);
  }

  @Post('reports')
  @HttpCode(204)
  async report(@CurrentClaims() claims: Claims, @Body() body: unknown): Promise<void> {
    await this.users.report(requireUser(claims), body);
  }
}
