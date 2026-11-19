import { Module } from '@nestjs/common';
import { MeController } from './me.controller';
import { MeService } from './me.service';

/** `/v1/me`. `DbService` comes from the global `DbModule` that `AppModule` registers. */
@Module({
  controllers: [MeController],
  providers: [MeService],
})
export class MeModule {}
