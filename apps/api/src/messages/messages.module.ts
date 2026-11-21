import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

/** `/v1/events/:id/messages`: hangout chat history and send. */
@Module({ controllers: [MessagesController], providers: [MessagesService] })
export class MessagesModule {}
