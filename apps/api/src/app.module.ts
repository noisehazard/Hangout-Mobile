import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AdminModule } from './admin/admin.module';
import { AuthGuard } from './auth/auth.guard';
import { JwtVerifier } from './auth/jwt-verifier';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { ENV, type Env } from './config/env';
import { DbModule } from './db/db.module';
import { EventsModule } from './events/events.module';
import { FriendsModule } from './friends/friends.module';
import { HealthController } from './health/health.controller';
import { MeModule } from './me/me.module';
import { MessagesModule } from './messages/messages.module';
import { PublicEventsModule } from './public-events/public-events.module';
import { UsersModule } from './users/users.module';

export { ENV };

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [DbModule.register(env.DATABASE_URL), MeModule, EventsModule, FriendsModule, MessagesModule, PublicEventsModule, UsersModule, AdminModule],
      controllers: [HealthController],
      providers: [
        { provide: ENV, useValue: env },
        {
          provide: JwtVerifier,
          useValue: new JwtVerifier({ secret: env.SUPABASE_JWT_SECRET, supabaseUrl: env.SUPABASE_URL }),
        },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
      exports: [ENV, JwtVerifier],
    };
  }
}
