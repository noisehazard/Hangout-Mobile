import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { clientIp } from '../common/client-ip';
import { ENV, type Env } from '../config/env';

@Controller('health')
export class HealthController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  @Public()
  @Get()
  health() {
    return { ok: true };
  }

  /**
   * The caller's own address as the rate limiter sees it. Used to check TRUST_PROXY_HOPS after a
   * deploy: it must show your real public IP, and a spoofed X-Forwarded-For must not change it.
   */
  @Public()
  @Get('ip')
  ip(@Req() req: Request) {
    return { ip: clientIp(req, this.env) };
  }
}
