import { type Clock, systemClock } from '@ccwis/contracts';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';

/** Placeholder consumer proving the worker boots; replaced by the pg-boss timer consumer. */
@Injectable()
export class HeartbeatService implements OnApplicationBootstrap {
  private readonly logger = new Logger(HeartbeatService.name);
  private readonly clock: Clock = systemClock;
  startedAt: Date | null = null;

  onApplicationBootstrap(): void {
    this.startedAt = this.clock.now();
    this.logger.log('worker started');
  }
}
