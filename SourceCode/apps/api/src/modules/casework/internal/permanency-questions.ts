import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { permanencyPlan } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase } from './casework.store.js';
import { validatedForm } from './validated-form.js';

const FORM = 'casework.permanency-questions';

/**
 * Increment 178: the CJAMS permanency plan questions (MAP r270-285; img15): court order received,
 * the proximity question, the nine narrative questions and whether the provider agrees, kept as the
 * form casework.permanency-questions on a plan version still in the worker's hands.
 * Increment 235 (spec part B, B10): v2 holds the ten questions word for word, each with an answer
 * and "Explanation required"; SAVE keeps a draft.
 */
@Injectable()
export class PermanencyQuestions {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  save(actor: ActorContext, planId: string, answers: FormResponse, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const [plan] = await tx.db.select().from(permanencyPlan).where(eq(permanencyPlan.id, planId));
      if (!plan) throw new NotFoundError('Permanency plan not found');
      assertFamilyWorker(await loadCase(tx, plan.caseId), actor.userId, caps);
      if (!['draft', 'returned'].includes(plan.status))
        throw new InvalidTransitionError('Only a draft or returned plan can be changed.');
      assertVersion(plan.version, ver, 'permanency plan');
      // Increment 235 (B10 SAVE): a draft; the submit guard questions-answered needs every answer.
      const { definition, version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        FORM,
        answers,
        {},
        {
          draft: true,
        },
      );
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: 'casework.permanency-plan',
        subjectId: planId,
        answers,
      });
      const [updated] = await tx.db
        .update(permanencyPlan)
        .set({
          questionsResponseId: responseId,
          version: plan.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(permanencyPlan.id, planId), eq(permanencyPlan.version, plan.version)))
        .returning();
      await tx.audit({
        action: 'casework.permanency-questions-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId },
      });
      return updated;
    });
  }

  async answers(tx: Tx, responseId: string | null) {
    return responseId ? (await this.responses.get(tx, responseId)).answers : null;
  }
}

/** Increment 178: the CJAMS plan columns (the concurrent goal's own date, comments, achieved date). */
export function cjamsColumns(input: {
  concurrentGoal?: string | undefined;
  concurrentSetOn?: string | undefined;
  primaryComments?: string | undefined;
  concurrentComments?: string | undefined;
  achievedOn?: string | undefined;
}) {
  return {
    concurrentSetOn: input.concurrentGoal ? (input.concurrentSetOn ?? null) : null,
    primaryComments: input.primaryComments?.trim() || null,
    concurrentComments: input.concurrentComments?.trim() || null,
    achievedOn: input.achievedOn ?? null,
  };
}
