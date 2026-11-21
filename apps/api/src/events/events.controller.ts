import { Controller, Get, Inject, NotFoundException, Param, Query } from '@nestjs/common';
import type { EventDetail, EventList } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { EventsService, NOT_FOUND } from './events.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('v1/events')
export class EventsController {
  constructor(@Inject(EventsService) private readonly events: EventsService) {}

  @Get()
  discover(@CurrentClaims() claims: Claims, @Query() query: Record<string, unknown>): Promise<EventList> {
    return this.events.discover(claims, query);
  }

  @Get(':id')
  detail(@CurrentClaims() claims: Claims, @Param('id') id: string, @Query('k') k?: unknown): Promise<EventDetail> {
    // Malformed ids/tokens are 404, like missing ones, so they cannot be told apart.
    if (!UUID.test(id) || (k !== undefined && (typeof k !== 'string' || !UUID.test(k)))) {
      throw new NotFoundException(NOT_FOUND);
    }
    return this.events.detail(claims, id, k as string | undefined);
  }
}
