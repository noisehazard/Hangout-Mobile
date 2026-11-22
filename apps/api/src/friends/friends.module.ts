import { Module } from '@nestjs/common';
import { FriendsController } from './friends.controller';
import { FriendsService } from './friends.service';
import { InvitesController } from './invites.controller';

/** `/v1/friends`, `/v1/invites` and `POST /v1/events/:id/invites`: friends, requests, close friends and invites. */
@Module({ controllers: [FriendsController, InvitesController], providers: [FriendsService] })
export class FriendsModule {}
