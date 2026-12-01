import { ConcurrencyConflictError } from '@ccwis/contracts';
import { guardianship } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PROGRAM_ASSIGNMENTS, type ProgramAssignments } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import type { GuardianshipActivation, GuardianshipActivationInput } from './guardianship-activation-port.js';

export const ACTIVATION_TABLE = 'casework.guardianship-activation';

/** What `casework.guardianship-activation` says for one trigger. */
export interface ActivationRule {
  readonly activate: boolean;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  readonly endProgramArea: string;
  readonly endReason: string;
}

export function activationRule(out: Readonly<Record<string, unknown>> | undefined): ActivationRule {
  return {
    activate: out?.['activate'] === true,
    programArea: String(out?.['programArea'] ?? ''),
    subProgramArea: String(out?.['subProgramArea'] ?? '') || null,
    endProgramArea: String(out?.['endProgramArea'] ?? ''),
    endReason: String(out?.['endReason'] ?? '') || 'other',
  };
}

/**
 * Increment 276 (GAP3-18, GAP3-19, GAP3-20, GAP4-23; second human review: eligibility for the
 * program, approvals): guardianship activation. Finance calls it inside the supervisor's approval
 * (default trigger: the first approved guardianship subsidy rate period). The child's guardianship
 * on the case (planning or granted, not withdrawn, newest first) becomes active from the guardianship
 * start; the child's program assignments change through the person module: the guardianship
 * assistance program opens from that date (its "updated by" is the approving supervisor) and the
 * out-of-home program, if still open, ends on it (an exit approved earlier already ended it,
 * increment 266). Each effect is audited on the case.
 */
@Injectable()
export class GuardianshipActivationService implements GuardianshipActivation {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
  ) {}

  async activate(tx: Tx, input: GuardianshipActivationInput): Promise<boolean> {
    const rule = activationRule(
      (await this.defs.decide(tx, ACTIVATION_TABLE, { trigger: input.trigger })).outputs[0],
    );
    if (!rule.activate) return false;
    const [row] = await tx.db
      .select()
      .from(guardianship)
      .where(
        and(
          eq(guardianship.caseId, input.caseId),
          eq(guardianship.childPersonId, input.childPersonId),
          inArray(guardianship.status, ['planning', 'finalised']),
        ),
      )
      .orderBy(desc(guardianship.createdAt))
      .limit(1);
    if (!row || row.activeOn) return false;
    const [saved] = await tx.db
      .update(guardianship)
      .set({
        activeOn: input.startOn,
        version: row.version + 1,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(and(eq(guardianship.id, row.id), eq(guardianship.version, row.version)))
      .returning({ id: guardianship.id });
    if (!saved) throw new ConcurrencyConflictError('Someone else changed this guardianship. Reload it.');
    const target = {
      recordType: SERVICE_CASE_RECORD as typeof SERVICE_CASE_RECORD,
      recordId: input.caseId,
      personId: input.childPersonId,
    };
    const opened =
      rule.programArea && this.programs.startFor
        ? await this.programs.startFor(tx, {
            ...target,
            programArea: rule.programArea,
            subProgramArea: rule.subProgramArea,
            startOn: input.startOn,
          })
        : false;
    const ended =
      rule.endProgramArea && this.programs.endFor
        ? await this.programs.endFor(tx, {
            ...target,
            programArea: rule.endProgramArea,
            endOn: input.startOn,
            endReason: rule.endReason,
          })
        : [];
    await tx.audit({
      action: 'casework.guardianship-activated',
      entityType: SERVICE_CASE_RECORD,
      entityId: input.caseId,
      after: {
        guardianshipId: row.id,
        childPersonId: input.childPersonId,
        trigger: input.trigger,
        activeOn: input.startOn,
        programOpened: opened ? rule.programArea : null,
        programEnded: ended.length ? rule.endProgramArea : null,
        endedAssignmentIds: ended,
      },
    });
    return true;
  }
}

/**
 * Increment 276 (GAP2-4, GAP3-7: "(active GAP)" on the plan row): each child's active guardianship
 * on the case, by child, with the day it became active.
 */
export async function activeGuardianshipsOn(tx: Tx, caseId: string): Promise<Map<string, string>> {
  const rows = await tx.db
    .select({ childPersonId: guardianship.childPersonId, activeOn: guardianship.activeOn })
    .from(guardianship)
    .where(and(eq(guardianship.caseId, caseId), inArray(guardianship.status, ['planning', 'finalised'])));
  return new Map(rows.filter((r) => r.activeOn).map((r) => [r.childPersonId, r.activeOn!]));
}
