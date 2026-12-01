import { NotFoundError } from '@ccwis/contracts';
import { livingArrangement } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  type HospitalizationDetails,
  PERSON_DIRECTORY,
  type PersonDirectory,
} from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalOutcome,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { LIVING_ARRANGEMENT_TABLE, SERVICE_CASE_RECORD } from '../casework.api.js';
import type { ArrangementDetails } from './living-arrangement-form.js';
import { loadRemoval, type LivingArrangementRow } from './removal.store.js';
import { ApprovalTrailReads } from './approval-trail-reads.js';
import { livingArrangementLabel } from './approval-summaries.js';

const WORKFLOW = 'casework.living-arrangement';
export const reportTimer = (arrangementId: string) => `missing-child-report:${arrangementId}`;

/**
 * Increment 229 (OOH-D-46): the arrangement's hospitalization block as the health record's
 * structured details (docs/briefs/increment-230.md §2). The ER visit date is the local date of the
 * ER start; the admission is the inpatient admission date. A stay with neither takes the
 * arrangement's start as its ER visit (an ER visit said "yes") or else as its admission.
 */
export function hospitalDetails(
  row: Pick<LivingArrangementRow, 'id' | 'startAt'>,
  h: NonNullable<ArrangementDetails['hospitalization']>,
  day: (at: Date) => string,
): HospitalizationDetails {
  let erVisitOn = h.erVisit !== 'no' && h.erStartAt ? day(new Date(h.erStartAt)) : undefined;
  let admittedOn = h.inpatientAdmission !== 'no' && h.admittedOn ? h.admittedOn : undefined;
  if (!erVisitOn && !admittedOn) {
    if (h.erVisit === 'yes') erVisitOn = day(row.startAt);
    else admittedOn = day(row.startAt);
  }
  const overstay = h.overstay === 'yes';
  return {
    ...(erVisitOn ? { erVisitOn } : {}),
    ...(admittedOn ? { admittedOn } : {}),
    hospitalName: h.hospitalName,
    ...(h.type ? { hospitalizationType: h.type } : {}),
    overstay: overstay ? 'yes' : 'no',
    ...(h.discharged === 'yes' && h.dischargedOn ? { dischargedOn: h.dischargedOn } : {}),
    ...(h.reason ? { reason: h.reason } : {}),
    ...(overstay && h.overstayStartOn ? { overstayStartOn: h.overstayStartOn } : {}),
    ...(overstay && h.overstayReason ? { overstayReason: h.overstayReason } : {}),
    livingArrangementId: row.id,
  };
}

/**
 * Supervisor approval of living arrangements, when the agency's `casework.living-arrangement` row
 * says `needsApproval` (Q20-1, increment 27), and the hospitalization a stay adds to the child's
 * health history (increment 20) once it stands.
 */
@Injectable()
export class LivingArrangementApprovals implements OnModuleInit {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly trailReads: ApprovalTrailReads,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['casework.living-arrangement'],
      // Increment 231 (OOH-D-32): the arrangement's approval trail follows its case's read rule.
      subjectTypes: ['casework.living-arrangement'],
      canReadSubject: (tx, s, p) => this.trailReads.livingArrangement(tx, s, p),
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  async rule(tx: Tx, type: string) {
    return (await this.defs.decide(tx, LIVING_ARRANGEMENT_TABLE, { type })).outputs[0] ?? {};
  }

  /** Sends a new arrangement to the supervisor; it stays "submitted" until decided. */
  async submit(tx: Tx, row: LivingArrangementRow, caseNumber: string): Promise<void> {
    const { definition } = await this.defs.currentWorkflow(tx, WORKFLOW);
    await tx.db
      .update(livingArrangement)
      .set({ status: definition.initial })
      .where(eq(livingArrangement.id, row.id));
    await this.approvals.submit(tx, {
      subjectType: 'casework.living-arrangement',
      subjectId: row.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: row.caseId,
      kind: 'casework.living-arrangement',
      title: `Living arrangement · ${caseNumber}`,
      summary: await livingArrangementLabel((table, key) => this.codes.labelOf(tx, table, key), row.type),
      dueAt: addHours(tx.now, 24),
    });
  }

  /** The hospitalization a stay adds to the child's health history, if the type says so. */
  async recordHealth(tx: Tx, row: LivingArrangementRow, childPersonId: string): Promise<void> {
    const type = String((await this.rule(tx, row.type))['healthRecordType'] ?? '');
    if (!type) return;
    if (!childPersonId) return;
    // Increment 176: the CJAMS hospitalization details (FD 15 ¶280: Hospital Name, Type, Overstay).
    // Increment 184 (OOH-52): labels, not codes, and the ER visit, admission and discharge dates.
    const h = (row.details as ArrangementDetails).hospitalization;
    const timeZone = await this.calendar.timeZone(tx);
    const day = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
    const description = h
      ? await this.hospitalization(tx, row.type, h, day)
      : row.note?.trim() || 'Hospital stay while in care';
    const healthRecordId = await this.persons.addHealthEvent(tx, childPersonId, {
      type,
      description,
      provider: h?.hospitalName ?? null,
      fromOn: day(row.startAt),
      ...(h?.discharged === 'yes' && h.dischargedOn ? { toOn: h.dischargedOn } : {}),
      // Increment 229 (OOH-D-46, the contract in increment-230.md): the structured details of
      // Person profile › Health › Hospitalization.
      ...(h && type === 'hospitalization'
        ? { details: { hospitalization: hospitalDetails(row, h, day) } }
        : {}),
    });
    await tx.db.update(livingArrangement).set({ healthRecordId }).where(eq(livingArrangement.id, row.id));
  }

  /** The health record's text: the CJAMS Hospitalization columns, with labels (increment 184). */
  private async hospitalization(
    tx: Tx,
    arrangementType: string,
    h: NonNullable<ArrangementDetails['hospitalization']>,
    day: (at: Date) => string,
  ): Promise<string> {
    const label = async (table: string, key: string | undefined) =>
      key ? ((await this.codes.labelOf(tx, table, key)) ?? key) : '';
    return [
      `${await label('living-arrangement-type', arrangementType)} at ${h.hospitalName}`,
      h.type ? `type ${await label('hospitalization-type', h.type)}` : '',
      h.erVisit === 'yes' && h.erStartAt ? `ER visit ${day(new Date(h.erStartAt))}` : '',
      h.inpatientAdmission === 'yes' && h.admittedOn ? `admitted ${h.admittedOn}` : '',
      `reason ${await label('hospitalization-reason', h.reason)}`,
      `overstay ${h.overstay === 'yes' ? 'yes' : 'no'}`,
      h.discharged === 'yes' && h.dischargedOn ? `discharged ${h.dischargedOn}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<ApprovalOutcome | void> {
    const [row] = await tx.db
      .select()
      .from(livingArrangement)
      .where(eq(livingArrangement.id, request.subjectId));
    if (!row) throw new NotFoundError('Living arrangement not found');
    const { definition } = await this.defs.currentWorkflow(tx, WORKFLOW);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    await tx.db
      .update(livingArrangement)
      .set({
        status: next.to,
        decisionNote: note ?? null,
        // Increment 229 (OOH-D-42, Q-6): a return no longer ends the arrangement; the worker
        // corrects it and sends it again (workflow v3), and a runaway's report timer keeps running.
        updatedBy: actor.userId,
        updatedAt: tx.now,
        version: row.version + 1,
      })
      .where(eq(livingArrangement.id, row.id));
    const child =
      row.childPersonId ?? (row.episodeId ? (await loadRemoval(tx, row.episodeId)).childPersonId : '');
    if (action === 'approve') await this.recordHealth(tx, row, child);
    await tx.audit({
      action: `casework.living-arrangement-${action === 'approve' ? 'approved' : 'returned'}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { arrangementId: row.id, type: row.type, note },
    });
    // Increment 229 (OOH-D-47): the type's approval message, with the child's Hospitalization tab.
    const message =
      action === 'approve' ? String((await this.rule(tx, row.type))['approvalMessage'] ?? '') : '';
    if (!message) return;
    return {
      message,
      ...(child ? { link: { path: `/app/persons/${child}`, query: { section: 'hospitalization' } } } : {}),
    };
  }
}
