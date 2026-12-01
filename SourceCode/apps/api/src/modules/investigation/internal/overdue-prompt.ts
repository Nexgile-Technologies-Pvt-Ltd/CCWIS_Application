import { InvalidTransitionError } from '@ccwis/contracts';
import { investigation, timer } from '@ccwis/db';
import { Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { InvestigationService } from './investigation.service.js';
import { requests, type InvestigationRow } from './investigation.store.js';

/**
 * CJAMS overdue reason pop-up (increment 100; FD 01 CPS IR "Overdue Reason"): when the face-to-face
 * contact is late and no overdue reason has been sent, the case's worker is asked for one on opening
 * the case. They may skip it a configured number of times (`investigation.overdue-prompt`, CJAMS 3);
 * after that it can only be answered.
 */
export async function overduePrompt(
  tx: Tx,
  defs: DefinitionReader,
  row: InvestigationRow,
  actorId: string,
): Promise<{ due: boolean; skipsLeft: number } | null> {
  if (row.status !== 'open' || row.workerId !== actorId) return null;
  const late = (
    await tx.db
      .select()
      .from(timer)
      .where(and(eq(timer.recordId, row.id), eq(timer.key, 'face-to-face')))
  ).some(
    (t) =>
      (t.status === 'satisfied' && t.satisfiedAt && t.satisfiedAt > t.dueAt) ||
      (t.status === 'open' && t.dueAt < tx.now),
  );
  if (!late) return null;
  const answered = (await requests(tx, row.id)).some(
    (r) => r.kind === 'overdue-reason' && (r.status === 'submitted' || r.status === 'approved'),
  );
  if (answered) return null;
  const max = Number(
    (await defs.decide(tx, 'investigation.overdue-prompt', { setting: 'max-skips' })).outputs[0]?.['value'] ??
      3,
  );
  return { due: true, skipsLeft: Math.max(0, max - row.overduePromptSkips) };
}

/** Skipping the pop-up, while skips are left (audited). */
@Injectable()
export class OverduePromptService {
  constructor(
    private readonly cases: InvestigationService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  skip(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.cases.work(actor, id, caps, async (tx, row) => {
      const prompt = await overduePrompt(tx, this.defs, row, actor.userId);
      if (!prompt) throw new InvalidTransitionError('No overdue reason is asked for on this case.');
      if (prompt.skipsLeft <= 0)
        throw new InvalidTransitionError('Give the overdue reason now; it can no longer be skipped.');
      await tx.db
        .update(investigation)
        .set({ overduePromptSkips: row.overduePromptSkips + 1 })
        .where(eq(investigation.id, row.id));
      await tx.audit({
        action: 'investigation.overdue-prompt-skipped',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { skipsLeft: prompt.skipsLeft - 1 },
      });
    });
  }
}

@Controller('investigation/cases')
export class OverduePromptController {
  constructor(private readonly prompts: OverduePromptService) {}

  @Post(':id/overdue-prompt/skip')
  @RequirePermission('investigation.case.use', 'use')
  skip(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.prompts.skip(a, id, capabilitiesOf(p.permissions));
  }
}
