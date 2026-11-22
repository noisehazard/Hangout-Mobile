import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/** `/v1/users/:id`, `/v1/users/:id/block` and `/v1/reports`. */
@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
