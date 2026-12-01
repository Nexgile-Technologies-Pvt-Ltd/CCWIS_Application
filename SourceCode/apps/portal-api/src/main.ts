import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { PortalApiModule } from './portal-api.module.js';

const app = await NestFactory.create(PortalApiModule);
app.setGlobalPrefix('portal/v1', { exclude: ['health'] });
app.enableShutdownHooks();
await app.listen(Number(process.env['PORT'] ?? 3100));
