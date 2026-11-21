import { Controller, Get, Inject, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import type { PublicEventDetail, PublicEventList } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { Public } from '../auth/public.decorator';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { PublicEventsService } from './public-events.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = 'This hangout is private or no longer exists';

@Controller('v1/public/events')
@Public()
@UseGuards(RateLimitGuard)
export class PublicEventsController {
  constructor(@Inject(PublicEventsService) private readonly events: PublicEventsService) {}

  @Get()
  browse(@CurrentClaims() claims: Claims, @Query() query: Record<string, unknown>): Promise<PublicEventList> {
    return this.events.browse(claims, query);
  }

  @Get(':id')
  detail(
    @CurrentClaims() claims: Claims,
    @Param('id') id: string,
    @Query('k') k?: unknown,
  ): Promise<PublicEventDetail> {
    // Malformed ids/tokens are 404, not 400, so they can't be told apart from missing events.
    if (!UUID.test(id) || (k !== undefined && (typeof k !== 'string' || !UUID.test(k)))) {
      throw new NotFoundException(NOT_FOUND);
    }
    return this.events.detail(claims, id, k as string | undefined);
  }
}
