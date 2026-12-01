import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { adoption, permanencyPlan } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { sanitizeRichText } from '../../../common/rich-text.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { type CaseworkCheck, PERMANENCY_GOAL_TABLE, SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase } from './casework.store.js';
import { PLANNING_RICH_TEXT } from './adoption-planning-steps.js';
import { assertStopOpen, tprItems } from './adoption-stops.js';
import { CourtLink } from './court-link.js';
import { validatedForm } from './validated-form.js';

const FORM = 'casework.adoption-planning';
type Row = typeof adoption.$inferSelect;

/** Whether a goal belongs to a family (`casework.permanency-goal` family; increment 178). */
export async function goalIn(tx: Tx, defs: DefinitionReader, goal: string | null, family: string) {
  if (!goal) return false;
  return (await defs.decide(tx, PERMANENCY_GOAL_TABLE, { goal })).outputs[0]?.['family'] === family;
}

/** An approved permanency plan with a goal of the adoption family (FD 07 §1; increment 178 variants). */
export function hasAdoptionGoalFamily(tx: Tx, defs: DefinitionReader, caseId: string, childPersonId: string) {
  return hasGoalFamily(tx, defs, caseId, childPersonId, 'adoption');
}

/**
 * An approved permanency plan whose primary or concurrent goal is of the family (`adoption`,
 * `guardianship`; increment 265 uses it for the guardianship start, GAP1-45).
 */
export async function hasGoalFamily(
  tx: Tx,
  defs: DefinitionReader,
  caseId: string,
  childPersonId: string,
  family: string,
) {
  const rows = await tx.db
    .select({ primary: permanencyPlan.primaryGoal, concurrent: permanencyPlan.concurrentGoal })
    .from(permanencyPlan)
    .where(
      and(
        eq(permanencyPlan.caseId, caseId),
        eq(permanencyPlan.childPersonId, childPersonId),
        eq(permanencyPlan.status, 'approved'),
      ),
    );
  for (const r of rows)
    if ((await goalIn(tx, defs, r.primary, family)) || (await goalIn(tx, defs, r.concurrent, family)))
      return true;
  return false;
}

/**
 * Increment 178: the CJAMS adoption planning steps (FD 07 ¶102-116; MAP r287-330): the TPR
 * recommendation (its court items come from the records), adoption efforts with the efforts to
 * place without subsidy, emotional ties and the narrative, kept as the form casework.adoption-planning.
 */
@Injectable()
export class AdoptionPlanning {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly court: CourtLink,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  /**
   * Increment 281: with `section` (a sub-step of the adoption planning stop: efforts, ties, narrative)
   * only that section's answers are replaced and the others kept, saved as a draft (what completes a
   * sub-step is `casework.adoption-planning-complete`). The planning is read-only while it is with
   * the supervisor and once approved (ADP3-19).
   */
  save(
    actor: ActorContext,
    id: string,
    input: FormResponse,
    caps: readonly string[],
    ver?: number,
    section?: string,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(adoption).where(eq(adoption.id, id));
      if (!row) throw new NotFoundError('Adoption not found');
      assertFamilyWorker(await loadCase(tx, row.caseId), actor.userId, caps);
      if (['finalised', 'withdrawn'].includes(row.status))
        throw new InvalidTransitionError('This adoption is closed.');
      assertVersion(row.version, ver, 'adoption');
      // Increment 280: the adoption planning stop opens once the TPR recommendation is saved.
      await assertStopOpen(
        tx,
        { defs: this.defs, court: this.court, responses: this.responses },
        row,
        'adoption-planning',
      );
      if (row.disclosureStatus === 'submitted' || row.disclosureStatus === 'approved')
        throw new InvalidTransitionError(
          row.disclosureStatus === 'approved'
            ? 'The adoption planning is approved and can no longer be changed.'
            : 'The adoption planning is with the supervisor for approval.',
        );
      const answers = await this.merged(tx, row, input, section);
      const { definition, version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        FORM,
        answers,
        {},
        { draft: Boolean(section) },
      );
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: 'casework.adoption',
        subjectId: id,
        answers,
      });
      const [updated] = await tx.db
        .update(adoption)
        .set({
          planningResponseId: responseId,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(adoption.id, id), eq(adoption.version, row.version)))
        .returning();
      await tx.audit({
        action: 'casework.adoption-planning-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { adoptionId: id },
      });
      return updated;
    });
  }

  /** Increment 281: the saved answers with one section replaced; rich text sanitised. */
  private async merged(tx: Tx, row: Row, input: FormResponse, section?: string): Promise<FormResponse> {
    const clean = (a: FormResponse): FormResponse => {
      const out: Record<string, FormResponse[string]> = { ...a };
      for (const k of PLANNING_RICH_TEXT)
        if (typeof out[k] === 'string') out[k] = sanitizeRichText(out[k] as string);
      return out;
    };
    if (!section) return clean(input);
    const { definition } = await this.defs.form(tx, FORM);
    const keys = definition.sections.find((s) => s.key === section)?.fields.map((f) => f.key);
    if (!keys) throw new ValidationError(`Unknown adoption planning sub-step: ${section}`);
    const saved = row.planningResponseId ? (await this.responses.get(tx, row.planningResponseId)).answers : {};
    const out: Record<string, FormResponse[string]> = {};
    for (const [k, v] of Object.entries(saved)) if (!keys.includes(k)) out[k] = v;
    for (const k of keys) if (input[k] !== undefined) out[k] = input[k];
    return clean(out);
  }

  /** The TPR recommendation items filled from the records (increment 280: adoption-stops.ts). */
  tprItems(tx: Tx, row: Row): Promise<CaseworkCheck[]> {
    return tprItems(tx, { defs: this.defs, court: this.court }, row, goalIn);
  }

  async view(tx: Tx, row: Row) {
    return {
      planning: row.planningResponseId
        ? (await this.responses.get(tx, row.planningResponseId)).answers
        : null,
      tprRecommendation: await this.tprItems(tx, row),
    };
  }
}
