import { Controller, Delete, Get, HttpCode, Inject, UnauthorizedException } from '@nestjs/common';
import type { Me } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { MeService } from './me.service';

/** An anon-key token passes the guard (role anon, no sub); these routes need a signed-in user. */
function requireUser(claims: Claims): Claims {
  if (claims.sub == null) throw new UnauthorizedException('Sign in first');
  return claims;
}

@Controller('v1/me')
export class MeController {
  constructor(@Inject(MeService) private readonly me: MeService) {}

  @Get()
  getMe(@CurrentClaims() claims: Claims): Promise<Me> {
    return this.me.getMe(requireUser(claims));
  }

  @Delete()
  @HttpCode(204)
  async deleteMe(@CurrentClaims() claims: Claims): Promise<void> {
    await this.me.deleteMe(requireUser(claims));
  }
}
