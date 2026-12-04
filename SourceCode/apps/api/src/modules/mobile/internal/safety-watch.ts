import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SYSTEM_USER_ID } from '../../platform/platform.api.js';
import { WorkerSafety } from './safety.js';

/**
 * Runs the overdue sweep (WorkerSafety.overdue; MOB-SAFE-01) every MOBILE_SAFETY_SWEEP_SECONDS in
 * the API process, for the tenant of this deployment (TENANT_AGENCY_ID), as the system user. The
 * scheduled jobs run hourly (cli/jobs.ts), too late for a worker's safety, so this sweep keeps its
 * own interval. Every API instance may run it: a visit is alerted once (WorkerSafety.overdue).
 */
@Injectable()
export class SafetyWatch implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('MobileSafety');
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly uow: UnitOfWork,
    private readonly safety: WorkerSafety,
  ) {}

  onApplicationBootstrap(): void {
    const seconds = this.config.MOBILE_SAFETY_SWEEP_SECONDS;
    if (!seconds) return;
    this.timer = setInterval(() => this.tick(), seconds * 1000);
    // The sweep never keeps the process alive on its own.
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  private tick(): void {
    if (this.running) return;
    this.running = this.uow
      .run(
        {
          agencyId: this.config.TENANT_AGENCY_ID,
          userId: SYSTEM_USER_ID,
          correlationId: 'mobile-safety-sweep',
        },
        async (tx) => {
          await this.safety.overdue(tx);
        },
      )
      .catch((err: unknown) => {
        this.logger.error(`overdue sweep failed: ${err instanceof Error ? err.message : 'unknown'}`);
      })
      .finally(() => {
        this.running = null;
      });
  }
}
