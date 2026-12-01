import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  PERSON_DIRECTORY,
  PROGRAM_ASSIGNMENTS,
  type PersonDirectory,
  type ProgramAssignments,
} from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import type { RemovalCjams } from './removal-form.js';
import { openOn } from './removal-disabilities.js';
import type { RemovalRow } from './removal.store.js';

/**
 * Increment 176: what a supervisor's approval of a removal does in CJAMS (FD 15 ¶152-154; MAP
 * r187-212): the child gets the "Out Of Home Program" assignment from the removal date
 * (`casework.removal-program`), and each condition answered Yes on the disability block becomes a
 * diagnosed condition on the child's health record (AFCARS 1355.44(b)(10)).
 */
@Injectable()
export class RemovalEffects {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  /**
   * Increment 266 (GAP2-31, GAP4-27, ADP4-12; "the Child Removal and OOH Program Assignment for the
   * client will be ended with the same date as the End Date, once supervisor approves"): when the
   * removal ends, the child's open program assignment named by `casework.removal-program` (event
   * `removal-ended`) ends on the exit date. Called inside the approving transaction, never on send.
   */
  async ended(tx: Tx, removal: RemovalRow, exitAt: Date): Promise<void> {
    const rule = (await this.defs.decide(tx, 'casework.removal-program', { event: 'removal-ended' }))
      .outputs[0];
    const area = String(rule?.['programArea'] ?? '');
    if (!area || !this.programs.endFor) return;
    const endOn = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      exitAt,
    );
    const ended = await this.programs.endFor(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: removal.caseId,
      personId: removal.childPersonId,
      programArea: area,
      endOn,
      endReason: String(rule?.['endReason'] ?? '') || 'other',
    });
    if (ended.length)
      await tx.audit({
        action: 'casework.removal-program-ended',
        entityType: SERVICE_CASE_RECORD,
        entityId: removal.caseId,
        after: { removalId: removal.id, programArea: area, endOn, assignmentIds: ended },
      });
  }

  async approved(tx: Tx, removal: RemovalRow): Promise<void> {
    const removedOn = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      removal.removedAt,
    );
    const program = (await this.defs.decide(tx, 'casework.removal-program', { event: 'removal-approved' }))
      .outputs[0];
    const area = String(program?.['programArea'] ?? '');
    if (area && this.programs.startFor) {
      const opened = await this.programs.startFor(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: removal.caseId,
        personId: removal.childPersonId,
        programArea: area,
        subProgramArea: String(program?.['subProgramArea'] ?? '') || null,
        startOn: removedOn,
      });
      if (opened)
        await tx.audit({
          action: 'casework.removal-program-opened',
          entityType: SERVICE_CASE_RECORD,
          entityId: removal.caseId,
          after: { removalId: removal.id, programArea: area, startOn: removedOn },
        });
    }
    const disability = (removal.cjams as { disability?: RemovalCjams['disability'] | null }).disability;
    if (!disability) return;
    const labels = new Map((await this.codes.values(tx, 'afcars-condition')).map((v) => [v.key, v.label]));
    // Increment 242 (B4): the band's own Save may already have written a condition to the profile;
    // a category with a current condition is not added twice.
    const today = await this.calendar.today(tx);
    const [profile] = await this.persons.wellbeing(tx, [removal.childPersonId]);
    const current = new Set(
      (profile?.health ?? [])
        .filter((h) => h.type === 'condition' && h.afcarsCondition && openOn(h, today))
        .map((h) => h.afcarsCondition),
    );
    for (const [condition, answer] of Object.entries(disability.conditions ?? {})) {
      if (answer !== 'yes' || current.has(condition)) continue;
      const d = disability.details?.[condition];
      await this.persons.addHealthEvent(tx, removal.childPersonId, {
        type: 'condition',
        description: [labels.get(condition) ?? condition, d?.comments].filter(Boolean).join(': '),
        provider: d?.evaluator ?? null,
        fromOn: d?.startOn ?? removedOn,
        toOn: d?.endOn ?? null,
        afcarsCondition: condition,
      });
    }
  }
}
