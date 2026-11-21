import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import type { Env } from './config/env';
import { toEnvelope } from './common/http-exception.filter';

export const BODY_LIMIT = '100kb';

/** Shared by main.ts and tests. Create the app with `{ bodyParser: false }`. */
export function configureApp(app: NestExpressApplication, env: Env): void {
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: false });
  app.useBodyParser('json', { limit: BODY_LIMIT });
  app.useBodyParser('urlencoded', { limit: BODY_LIMIT, extended: true });
  // Body-parser errors never reach Nest filters (they fire before routing), so map them here.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    const { status, body } = toEnvelope(err);
    res.status(status).json(body);
  });
}
