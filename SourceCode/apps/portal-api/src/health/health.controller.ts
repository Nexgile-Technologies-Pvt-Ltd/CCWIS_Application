import type { Health } from '@ccwis/contracts';
import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  get(): Health {
    return { status: 'ok', service: 'portal-api', version: process.env['APP_VERSION'] ?? '0.0.0' };
  }
}
