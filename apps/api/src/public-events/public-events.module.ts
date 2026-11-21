import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { PublicEventsController } from './public-events.controller';
import { PublicEventsService } from './public-events.service';

/** `/v1/public/events`: logged-out browse + detail. `ENV` and `DbService` are global. */
@Module({
  controllers: [PublicEventsController],
  providers: [PublicEventsService, RateLimitGuard],
})
export class PublicEventsModule {}
