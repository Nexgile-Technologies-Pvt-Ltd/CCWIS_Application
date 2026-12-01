import { jobRun } from '@ccwis/db';
import { Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import type { ScheduledJob, ScheduledJobs } from '../workflow.api.js';

export interface JobOutcome {
  readonly job: string;
  readonly period: string | null;
  readonly status: 'not-due' | 'already-run' | 'done' | 'failed';
  readonly result?: Record<string, unknown>;
}

/**
 * Scheduled jobs (increment 64). Modules register their jobs at start-up; the job runner (the CLI
 * `cli/jobs.js`, started daily by the deployment's scheduler) asks each job whether it is due and
 * for which period, claims the period in `workflow.job_run`, and runs it. A period is claimed once,
 * so starting the runner twice, or on two instances, runs nothing twice. When a job runs and how
 * often is the job's own agency setting, not the scheduler's.
 */
@Injectable()
export class JobRunner implements ScheduledJobs {
  private readonly logger = new Logger(JobRunner.name);
  private readonly jobs = new Map<string, ScheduledJob>();

  constructor(private readonly uow: UnitOfWork) {}

  register(job: ScheduledJob): void {
    if (this.jobs.has(job.key)) throw new Error(`Job ${job.key} registered twice`);
    this.jobs.set(job.key, job);
  }

  keys(): string[] {
    return [...this.jobs.keys()].sort();
  }

  /**
   * Runs every due job for the actor's agency, each in its own transaction; `only` limits it to the
   * named jobs (one job's check or a manual rerun, without running the agency's other jobs).
   */
  async runDue(actor: ActorContext, only?: readonly string[]): Promise<JobOutcome[]> {
    const out: JobOutcome[] = [];
    for (const key of this.keys()) {
      if (only && !only.includes(key)) continue;
      out.push(await this.runOne(actor, this.jobs.get(key)!));
    }
    return out;
  }

  private async runOne(actor: ActorContext, job: ScheduledJob): Promise<JobOutcome> {
    try {
      return await this.uow.run(actor, async (tx) => {
        const period = await job.due(tx);
        if (!period) return { job: job.key, period: null, status: 'not-due' as const };
        const [claimed] = await tx.db
          .insert(jobRun)
          .values({
            agencyId: actor.agencyId,
            jobKey: job.key,
            period,
            status: 'running',
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .onConflictDoNothing()
          .returning({ id: jobRun.id });
        if (!claimed) return { job: job.key, period, status: 'already-run' as const };
        const result = await job.run(tx);
        await tx.db
          .update(jobRun)
          .set({ status: 'done', result, finishedAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(jobRun.id, claimed.id), eq(jobRun.agencyId, actor.agencyId)));
        await tx.audit({
          action: 'workflow.job-run',
          entityType: 'workflow.job',
          entityId: claimed.id,
          after: { job: job.key, period, result },
        });
        return { job: job.key, period, status: 'done' as const, result };
      });
    } catch (err) {
      // The claim rolls back with the job, so the next start tries the period again.
      this.logger.error(`job ${job.key} failed: ${err instanceof Error ? err.name : 'unknown'}`);
      return { job: job.key, period: null, status: 'failed' };
    }
  }
}
