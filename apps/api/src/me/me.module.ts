import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { MeController } from './me.controller';
import { MeService } from './me.service';

/** `/v1/me`. `DbService` comes from the global `DbModule` that `AppModule` registers. */
@Module({
  imports: [EventsModule],
  controllers: [MeController],
  providers: [MeService],
})
export class MeModule {}
