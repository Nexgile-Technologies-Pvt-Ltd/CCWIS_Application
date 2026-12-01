import { InvalidTransitionError } from '@ccwis/contracts';
import { caseMember, serviceCase } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, arrayContains, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PROGRAM_ASSIGNMENTS, type ProgramAssignments } from '../../person/person.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { loadCase } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';

/** Participant roles of a report as case member roles (as when a case opens). */
const MEMBER_ROLE: Record<string, string> = {
  'alleged-victim': 'child',
  child: 'child',
  'alleged-maltreator': 'parent',
  parent: 'parent',
  caregiver: 'parent',
  // Video 10 validation (C-1.3): the card's initial-contact-caregiver mark on the service case.
  'initial-contact-caregiver': 'initial-contact-caregiver',
};
const OPEN = ['to-be-assigned', 'open'];

/**
 * Increment 178 (Case Connect, FD 16 ¶2-15): a CPS case connects to an existing service case of the
 * family as well as to a new one. On connect the report's people join the case; afterwards the
 * service case reads the CPS contacts and assessments through (they keep flowing, FD 16 ¶7, ¶15).
 */
@Injectable()
export class CaseConnect {
  constructor(
    private readonly investigations: InvestigationLink,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
  ) {}

  /**
   * Open service cases that share a person with the report: the family's cases. Demo validation
   * (video 15, B1 "Re-use"): with the county and the start and end dates the supervisor's grid shows.
   */
  async connectable(tx: Tx, personIds: readonly string[]) {
    if (personIds.length === 0) return [];
    const rows = await tx.db
      .selectDistinct({
        id: serviceCase.id,
        caseNumber: serviceCase.caseNumber,
        status: serviceCase.status,
        county: serviceCase.county,
        openedAt: serviceCase.openedAt,
        closedAt: serviceCase.closedAt,
      })
      .from(serviceCase)
      .innerJoin(caseMember, eq(caseMember.caseId, serviceCase.id))
      .where(
        and(
          inArray(caseMember.personId, [...personIds]),
          isNull(caseMember.deletedAt),
          inArray(serviceCase.status, OPEN),
          isNull(serviceCase.sealedAt),
        ),
      );
    return rows.map((r) => ({
      id: r.id,
      caseNumber: r.caseNumber,
      status: r.status,
      county: r.county,
      startOn: r.openedAt.toISOString().slice(0, 10),
      endOn: r.closedAt ? r.closedAt.toISOString().slice(0, 10) : null,
    }));
  }

  async connect(
    tx: Tx,
    caseId: string,
    reportId: string,
    participants: readonly { personId: string; roles: readonly string[] }[],
  ): Promise<{ id: string; caseNumber: string }> {
    const row = await loadCase(tx, caseId);
    if (!OPEN.includes(row.status) || row.sealedAt)
      throw new InvalidTransitionError('That service case is not open.');
    const family = await this.connectable(
      tx,
      participants.map((p) => p.personId),
    );
    if (!family.some((c) => c.id === caseId))
      throw new InvalidTransitionError('That service case is not one of this family’s cases.');
    if (row.reportId === reportId || row.connectedReportIds.includes(reportId)) return row;
    const present = (
      await tx.db
        .select({ personId: caseMember.personId })
        .from(caseMember)
        .where(and(eq(caseMember.caseId, caseId), isNull(caseMember.deletedAt)))
    ).map((m) => m.personId);
    const added = participants.filter((p) => !present.includes(p.personId));
    for (const p of added)
      await tx.db.insert(caseMember).values({
        agencyId: tx.actor.agencyId,
        caseId,
        personId: p.personId,
        roles: [...new Set(p.roles.map((r) => MEMBER_ROLE[r] ?? 'other'))],
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
    if (added.length)
      await this.programs.open(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: caseId,
        personIds: added.map((p) => p.personId),
        programArea: row.programArea,
        subProgramArea: row.subProgramArea,
      });
    await tx.db
      .update(serviceCase)
      .set({
        connectedReportIds: [...row.connectedReportIds, reportId],
        version: row.version + 1,
        updatedAt: tx.now,
        updatedBy: tx.actor.userId,
      })
      .where(eq(serviceCase.id, caseId));
    await tx.audit({
      action: 'casework.case-connected',
      entityType: SERVICE_CASE_RECORD,
      entityId: caseId,
      after: { reportId, added: added.length },
    });
    return row;
  }

  /** The newest open case connected to a report besides the one it opened. */
  async connectedTo(tx: Tx, reportId: string) {
    const [row] = await tx.db
      .select({ id: serviceCase.id, caseNumber: serviceCase.caseNumber, status: serviceCase.status })
      .from(serviceCase)
      .where(
        and(
          arrayContains(serviceCase.connectedReportIds, [reportId]),
          notInArray(serviceCase.status, ['cancelled']),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  /** The CPS contacts and assessments of the case's reports, read through (FD 16 ¶6-15). */
  cpsRecords(tx: Tx, reportIds: readonly string[]) {
    return this.investigations.cpsRecords(tx, reportIds);
  }
}
