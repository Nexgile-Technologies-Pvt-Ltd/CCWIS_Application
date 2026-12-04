import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { json, type NextFunction, type Request, type Response } from 'express';
import { AppModule } from './app.module.js';
import { JsonLogger } from './common/json-logger.js';

/**
 * CCWIS Field mobile app (technical documentation §6.5, C13): a batch of device commands may be up
 * to 1 MB (one drawn signature alone can be 200 KB). Every other JSON body keeps Nest's default
 * limit. The parser is named, so Nest still registers its own JSON parser for the other routes (it
 * skips registering one when a middleware named `jsonParser` is already in place); a body this
 * parser has read is left as it is by the next one.
 */
export const MOBILE_BATCH_BYTES = 1024 * 1024;
export function applyRequestLimits(app: INestApplication): void {
  const parse = json({ limit: MOBILE_BATCH_BYTES });
  app.use(
    '/api/v1/mobile/commands',
    function mobileBatchJson(req: Request, res: Response, next: NextFunction) {
      parse(req, res, next);
    },
  );
}

/** Builds the application with the same settings in main.ts and in tests. */
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: new JsonLogger('api'), bufferLogs: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  applyRequestLimits(app);
  app.enableShutdownHooks();
  return app;
}
