import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { ListingsController } from './listings.controller';
import { PublicEventsController } from './public-events.controller';
import { PublicEventsService } from './public-events.service';

/** `/v1/public/events`: logged-out browse + detail; `/v1/public/listings`: imported events not on the map. `ENV` and `DbService` are global. */
@Module({
  controllers: [PublicEventsController, ListingsController],
  providers: [PublicEventsService, RateLimitGuard],
})
export class PublicEventsModule {}
