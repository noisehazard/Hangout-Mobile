import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { loadEnv } from './config/env';
import { startKeepAwake } from './keep-awake';

async function bootstrap() {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), {
    bodyParser: false,
  });
  app.disable('x-powered-by');
  configureApp(app, env);
  await app.listen(env.PORT, '0.0.0.0');
  startKeepAwake(process.env.RENDER_EXTERNAL_URL);
}

void bootstrap();
