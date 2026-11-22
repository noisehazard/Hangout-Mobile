import { Body, Controller, Delete, Get, HttpCode, Inject, Patch, UnauthorizedException } from '@nestjs/common';
import type { BlockedUser, EventList, Me } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { EventsService } from '../events/events.service';
import { MeService } from './me.service';

/** The guard already rejects tokens without a user here; this keeps the type narrowing honest. */
function requireUser(claims: Claims): Claims {
  if (claims.sub == null) throw new UnauthorizedException('Sign in first');
  return claims;
}

@Controller('v1/me')
export class MeController {
  constructor(
    @Inject(MeService) private readonly me: MeService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  @Get('events')
  myEvents(@CurrentClaims() claims: Claims): Promise<EventList> {
    return this.events.mine(requireUser(claims));
  }

  @Get()
  getMe(@CurrentClaims() claims: Claims): Promise<Me> {
    return this.me.getMe(requireUser(claims));
  }

  @Patch()
  updateMe(@CurrentClaims() claims: Claims, @Body() body: unknown): Promise<Me> {
    return this.me.updateMe(requireUser(claims), body);
  }

  @Get('blocked')
  blocked(@CurrentClaims() claims: Claims): Promise<{ blocked: BlockedUser[] }> {
    return this.me.blocked(requireUser(claims));
  }

  @Delete()
  @HttpCode(204)
  async deleteMe(@CurrentClaims() claims: Claims): Promise<void> {
    await this.me.deleteMe(requireUser(claims));
  }
}
