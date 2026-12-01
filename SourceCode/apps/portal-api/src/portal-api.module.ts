import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';

/**
 * Public-facing edge (engineering-standard §1): a separate deployable with its own security
 * boundary. It never reaches the case database directly; it calls the api's public contracts.
 */
@Module({ controllers: [HealthController] })
export class PortalApiModule {}
