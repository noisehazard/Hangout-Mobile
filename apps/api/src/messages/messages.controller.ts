import { Body, Controller, Get, Inject, NotFoundException, Param, Post, Query, UnauthorizedException } from '@nestjs/common';
import type { Message } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { NOT_FOUND } from '../events/events.service';
import { MessagesService } from './messages.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUser(claims: Claims): Claims {
  if (claims.sub == null) throw new UnauthorizedException('Sign in first');
  return claims;
}

function eventId(id: string): string {
  if (!UUID.test(id)) throw new NotFoundException(NOT_FOUND);
  return id;
}

@Controller('v1/events/:id/messages')
export class MessagesController {
  constructor(@Inject(MessagesService) private readonly messages: MessagesService) {}

  @Get()
  list(
    @CurrentClaims() claims: Claims,
    @Param('id') id: string,
    @Query('before') before?: unknown,
  ): Promise<{ messages: Message[] }> {
    return this.messages.list(requireUser(claims), eventId(id), before);
  }

  @Post()
  send(@CurrentClaims() claims: Claims, @Param('id') id: string, @Body() body: unknown): Promise<Message> {
    return this.messages.send(requireUser(claims), eventId(id), body);
  }
}
