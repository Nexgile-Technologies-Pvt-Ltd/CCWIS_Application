import { serviceCase } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { SERVICE_CASES, type ServiceCases } from '../casework.api.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  APPROVAL_UNITS,
  type ApprovalRecordColumns,
  type ApprovalUnits,
  type ApprovalUnitsRegistry,
} from '../../workflow/workflow.api.js';

/** Increment 141: a service case's unit (removals, placements, plans, closure, the case's finance requests), for
 * the approval inbox's data scope. */
@Injectable()
export class CaseApprovalUnits implements ApprovalUnits, OnModuleInit {
  readonly recordTypes = ['casework.service-case'];

  constructor(
    @Inject(APPROVAL_UNITS) private readonly registry: ApprovalUnitsRegistry,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async unitsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string | null>> {
    const facts = await this.cases.readFacts(tx, ids);
    return new Map(ids.map((id) => [id, facts.get(id)?.orgUnitId ?? null]));
  }

  /**
   * Increment 156 (CJAMS CASE PENDING APPROVAL, v3 45m50s; ASSESSMENTS PENDING APPROVAL, v3 43m44s):
   * the case number, the intake number, the head of household (from the intake), RECEIVED DATE &
   * TIME (when the case was opened, as CJAMS shows the case start), SERVICE TYPE (program area) and
   * SERVICE SUB TYPE (sub program area), with their configured labels.
   */
  async columnsOf(tx: Tx, ids: readonly string[]): Promise<Map<string, ApprovalRecordColumns>> {
    if (!ids.length) return new Map();
    const rows = await tx.db
      .select({
        id: serviceCase.id,
        caseNumber: serviceCase.caseNumber,
        reportId: serviceCase.reportId,
        openedAt: serviceCase.openedAt,
        programArea: serviceCase.programArea,
        subProgramArea: serviceCase.subProgramArea,
      })
      .from(serviceCase)
      .where(inArray(serviceCase.id, [...ids]));
    const intakes = new Map<string, { reportNumber: string; hoh: string | null }>();
    for (const reportId of new Set(rows.map((r) => r.reportId).filter((x): x is string => !!x))) {
      const s = await this.intake.summary(tx, reportId);
      intakes.set(reportId, { reportNumber: s.reportNumber, hoh: s.headOfHouseholdPersonId });
    }
    const hohIds = [...intakes.values()].map((i) => i.hoh).filter((x): x is string => !!x);
    const people = new Map(
      (await this.persons.summaries(tx, [...new Set(hohIds)])).map((p) => [
        p.id,
        `${p.givenName} ${p.familyName}`.trim(),
      ]),
    );
    const label = async (table: string, key: string | null) =>
      key ? ((await this.codes.labelOf(tx, table, key)) ?? key) : null;
    const out = new Map<string, ApprovalRecordColumns>();
    for (const r of rows) {
      const i = r.reportId ? intakes.get(r.reportId) : undefined;
      out.set(r.id, {
        caseNumber: r.caseNumber,
        intakeNumber: i?.reportNumber ?? null,
        headOfHousehold: i?.hoh ? (people.get(i.hoh) ?? null) : null,
        receivedAt: r.openedAt.toISOString(),
        serviceType: await label('program-area', r.programArea),
        serviceSubType: await label('sub-program-area', r.subProgramArea),
      });
    }
    return out;
  }
}
