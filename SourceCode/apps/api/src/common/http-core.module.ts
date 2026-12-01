import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HealthController } from '../health/health.controller.js';
import { CorrelationIdMiddleware } from './correlation-id.middleware.js';
import { DomainErrorFilter } from './domain-error.filter.js';

/** HTTP concerns shared by every route: health, correlation ids, the one error filter. */
@Module({
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: DomainErrorFilter }],
})
export class HttpCoreModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*path');
  }
}
