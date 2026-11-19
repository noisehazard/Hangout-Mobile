import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth/auth.guard';
import { JwtVerifier } from './auth/jwt-verifier';
import { HttpExceptionFilter } from './common/http-exception.filter';
import type { Env } from './config/env';
import { DbModule } from './db/db.module';
import { HealthController } from './health/health.controller';
import { MeModule } from './me/me.module';

export const ENV = Symbol('ENV');

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [DbModule.register(env.DATABASE_URL), MeModule],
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
