import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { loadConfig } from './config/env';

async function bootstrap() {
  const cfg = loadConfig();
  const app = await NestFactory.create(AppModule);

  app.use(helmet());
  app.enableShutdownHooks();
  app.enableCors({
    origin: cfg.corsOrigin.split(',').map((o) => o.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  });
  app.setGlobalPrefix('api/v1');

  await app.listen(cfg.port, cfg.host);
  console.log(`OpenReview API listening on http://${cfg.host}:${cfg.port}/api/v1`);
}

bootstrap().catch((err) => {
  console.error('Failed to start OpenReview API:', err);
  process.exit(1);
});
