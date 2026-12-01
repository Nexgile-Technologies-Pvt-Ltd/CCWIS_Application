import { InvalidTransitionError } from '@ccwis/contracts';
import { caseContact } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { serviceLogsOf } from './case-closure-extras.js';
import { assertFamilyWorker, loadCase, saveCase, type ServiceCaseRow } from './casework.store.js';
import { contactHasPurpose } from './contact.service.js';
import { fieldError } from './removal.store.js';

const TABLE = 'casework.program-change';

interface ProgramRule {
  readonly codeTable: string;
  readonly requiredContactPurpose: string;
  readonly requiredContactLabel: string;
  /** Increment 190 (KIN-40): every service log on the case has its actual end date first. */
  readonly serviceLogsEnded: boolean;
  readonly serviceLogsLabel: string;
  /** Increment 190 (KIN-40): the message CJAMS shows above the checklist. */
  readonly checklistMessage: string;
}

/**
 * The case's sub-program area and changing it (FD 04 "Program Assignment"; increment 19): which
 * values are allowed and what must be on the case first are the `casework.program-change` table, so
 * a program without a row cannot be changed here.
 */
@Injectable()
export class ProgramService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  async view(tx: Tx, row: ServiceCaseRow) {
    const rule = await this.rule(tx, row.programArea);
    return {
      programArea: row.programArea,
      subProgramArea: row.subProgramArea,
      codeTable: rule.codeTable,
      checklistMessage: rule.checklistMessage,
      checks: await this.checks(tx, row, rule),
    };
  }

  change(actor: ActorContext, caseId: string, to: string, reason: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new InvalidTransitionError('Only an open case changes program.');
      const rule = await this.rule(tx, row.programArea);
      if (!rule.codeTable)
        throw new InvalidTransitionError('This program has no sub-programs to change between.');
      await assertCodes(tx, this.codes, [{ field: 'subProgramArea', table: rule.codeTable, value: to }]);
      if (to === row.subProgramArea)
        throw fieldError('subProgramArea', 'UNCHANGED', 'Choose a different program.');
      const unmet = (await this.checks(tx, row, rule)).filter((c) => !c.met);
      if (unmet.length)
        throw new InvalidTransitionError(`Complete first: ${unmet.map((c) => c.label).join('; ')}.`);
      await saveCase(tx, row, { subProgramArea: to });
      await tx.audit({
        action: 'casework.program-changed',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        before: { subProgramArea: row.subProgramArea },
        after: { subProgramArea: to, reason, rule: TABLE },
      });
      return { subProgramArea: to };
    });
  }

  private async checks(tx: Tx, row: ServiceCaseRow, rule: ProgramRule) {
    const checks: { key: string; label: string; met: boolean; detail: string }[] = [];
    if (rule.requiredContactPurpose) {
      const found = await tx.db
        .select({ id: caseContact.id })
        .from(caseContact)
        .where(
          and(
            eq(caseContact.caseId, row.id),
            contactHasPurpose(rule.requiredContactPurpose),
            isNull(caseContact.addendumOf),
          ),
        )
        .limit(1);
      checks.push({
        key: 'required-contact',
        label: rule.requiredContactLabel,
        met: found.length > 0,
        detail: found.length > 0 ? 'Recorded' : 'Missing',
      });
    }
    if (rule.serviceLogsEnded) {
      const open = (await serviceLogsOf(tx, row.id)).filter((l) => !l.actualEnd).length;
      checks.push({
        key: 'service-logs-ended',
        label: rule.serviceLogsLabel || 'All service logs are end dated',
        met: open === 0,
        detail: open ? `${open} service log(s) without an end date` : 'All end dated',
      });
    }
    return checks;
  }

  private async rule(tx: Tx, programArea: string): Promise<ProgramRule> {
    const out = (await this.defs.decide(tx, TABLE, { programArea })).outputs[0] ?? {};
    return {
      codeTable: String(out['codeTable'] ?? ''),
      requiredContactPurpose: String(out['requiredContactPurpose'] ?? ''),
      requiredContactLabel: String(out['requiredContactLabel'] ?? ''),
      serviceLogsEnded: out['serviceLogsEnded'] === true,
      serviceLogsLabel: String(out['serviceLogsLabel'] ?? ''),
      checklistMessage: String(out['checklistMessage'] ?? ''),
    };
  }
}
