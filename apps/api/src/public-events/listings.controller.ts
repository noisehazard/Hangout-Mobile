import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { ListingList } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { Public } from '../auth/public.decorator';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { PublicEventsService } from './public-events.service';

/** `/v1/public/listings`: imported events not on the map yet, for anyone. */
@Controller('v1/public/listings')
@Public()
@UseGuards(RateLimitGuard)
export class ListingsController {
  constructor(@Inject(PublicEventsService) private readonly events: PublicEventsService) {}

  @Get()
  list(@CurrentClaims() claims: Claims): Promise<ListingList> {
    return this.events.listings(claims);
  }
}
