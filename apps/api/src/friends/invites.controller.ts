import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import type { Invite } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { NOT_FOUND } from '../events/events.service';
import { requireUser, uuidParam } from './friends.controller';
import { FriendsService } from './friends.service';

/** Invites to hangouts: the caller's inbox, answering, and inviting a friend to an event. */
@Controller('v1')
export class InvitesController {
  constructor(@Inject(FriendsService) private readonly friends: FriendsService) {}

  @Get('invites')
  list(@CurrentClaims() claims: Claims): Promise<{ invites: Invite[] }> {
    return this.friends.invites(requireUser(claims));
  }

  @Post('invites/:id/accept')
  @HttpCode(204)
  async accept(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.respondInvite(requireUser(claims), uuidParam(id), true);
  }

  @Post('invites/:id/decline')
  @HttpCode(204)
  async decline(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.respondInvite(requireUser(claims), uuidParam(id), false);
  }

  @Post('events/:id/invites')
  @HttpCode(204)
  async invite(@CurrentClaims() claims: Claims, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    await this.friends.inviteFriend(requireUser(claims), uuidParam(id, NOT_FOUND), body);
  }
}
