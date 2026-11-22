import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  UnauthorizedException,
} from '@nestjs/common';
import type { Friend, FriendRequest } from '@hangout/shared';
import { CurrentClaims } from '../auth/claims.decorator';
import type { Claims } from '../auth/jwt-verifier';
import { FriendsService } from './friends.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requireUser(claims: Claims): Claims {
  if (claims.sub == null) throw new UnauthorizedException('Sign in first');
  return claims;
}

export function uuidParam(id: string, message = 'Not found'): string {
  if (!UUID.test(id)) throw new NotFoundException(message);
  return id;
}

@Controller('v1/friends')
export class FriendsController {
  constructor(@Inject(FriendsService) private readonly friends: FriendsService) {}

  @Get()
  list(@CurrentClaims() claims: Claims): Promise<{ friends: Friend[] }> {
    return this.friends.list(requireUser(claims));
  }

  @Get('requests')
  requests(@CurrentClaims() claims: Claims): Promise<{ requests: FriendRequest[] }> {
    return this.friends.requests(requireUser(claims));
  }

  @Post('requests')
  @HttpCode(204)
  async send(@CurrentClaims() claims: Claims, @Body() body: unknown): Promise<void> {
    await this.friends.sendRequest(requireUser(claims), body);
  }

  @Post('requests/:id/accept')
  @HttpCode(204)
  async accept(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.respondRequest(requireUser(claims), uuidParam(id), true);
  }

  @Post('requests/:id/decline')
  @HttpCode(204)
  async decline(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.respondRequest(requireUser(claims), uuidParam(id), false);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.remove(requireUser(claims), uuidParam(id));
  }

  @Put(':id/close')
  @HttpCode(204)
  async addClose(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.setClose(requireUser(claims), uuidParam(id), true);
  }

  @Delete(':id/close')
  @HttpCode(204)
  async removeClose(@CurrentClaims() claims: Claims, @Param('id') id: string): Promise<void> {
    await this.friends.setClose(requireUser(claims), uuidParam(id), false);
  }
}
