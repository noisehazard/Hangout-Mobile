import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import type { EventDetail, EventList } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { EventsService, NOT_FOUND } from './events.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The guard already rejects tokens without a user on these routes; this keeps the types honest. */
function requireUser(claims: Claims): Claims {
  if (claims.sub == null) throw new UnauthorizedException('Sign in first');
  return claims;
}

/** Malformed ids are 404, like missing ones, so they cannot be told apart. */
function eventId(id: string): string {
  if (!UUID.test(id)) throw new NotFoundException(NOT_FOUND);
  return id;
}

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

  @Post()
  async create(@CurrentClaims() claims: Claims, @Body() body: unknown): Promise<{ id: string }> {
    return { id: await this.events.create(requireUser(claims), body) };
  }

  @Patch(':id')
  @HttpCode(204)
  async update(@CurrentClaims() claims: Claims, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    await this.events.update(requireUser(claims), eventId(id), body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.events.remove(requireUser(claims), eventId(id));
  }

  @Post(':id/join')
  @HttpCode(204)
  async join(@CurrentClaims() claims: Claims, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    await this.events.join(requireUser(claims), eventId(id), body);
  }

  @Delete(':id/join')
  @HttpCode(204)
  async leave(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.events.leave(requireUser(claims), eventId(id));
  }

  @Post(':id/duplicate')
  async duplicate(
    @CurrentClaims() claims: Claims,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<{ id: string }> {
    return { id: await this.events.duplicate(requireUser(claims), eventId(id), body) };
  }

  @Post(':id/link')
  @HttpCode(200)
  async enableLink(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<{ token: string }> {
    return { token: await this.events.enableLink(requireUser(claims), eventId(id)) };
  }

  @Delete(':id/link')
  @HttpCode(204)
  async disableLink(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.events.disableLink(requireUser(claims), eventId(id));
  }
}
