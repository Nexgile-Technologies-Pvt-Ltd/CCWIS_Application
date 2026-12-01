import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { investigationHistory } from './history-port.js';
import { allegationFinding, investigation, investigationParticipant } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CASE_ASSIGNMENTS, type CaseAssignments } from '../../workflow/workflow.api.js';
import {
  INTAKE_READER,
  INVESTIGATION_PORT_BINDING,
  type IntakeReader,
  type InvestigationPortBinding,
  type OpenInvestigation,
} from '../../intake/intake.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  PERSON_DIRECTORY,
  type PersonDirectory,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD } from '../investigation.api.js';
import { addHours, caseWorkflowFor, closureHours, startCaseTimer } from './case-timers.js';
import {
  assertCanSee,
  assertFindingsAllowed,
  loadInvestigation,
  participants,
  saveInvestigation,
  type InvestigationRow,
} from './investigation.store.js';

/** Investigation lifecycle and casework (CPS-IR stages 3, 4, 8, 9). */
@Injectable()
export class InvestigationService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(INVESTIGATION_PORT_BINDING) private readonly binding: InvestigationPortBinding,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  onModuleInit(): void {
    this.binding.bind({
      open: (tx, input) => this.open(tx, input),
      cancel: (tx, id, reason) => this.cancel(tx, id, reason),
      history: (tx, ids) => investigationHistory(tx, ids),
    });
  }

  /** Screen-in opens the case in the screening transaction; the worker accepts it from their queue. */
  async open(tx: Tx, input: OpenInvestigation): Promise<{ id: string; caseNumber: string }> {
    const config = await caseWorkflowFor(tx, this.defs, input.pathway);
    const { workflowKey, caseLabel } = config;
    const { definition, version } = await this.defs.currentWorkflow(tx, workflowKey);
    const [row] = await tx.db
      .insert(investigation)
      .values({
        agencyId: tx.actor.agencyId,
        caseNumber: await this.numbering.next(tx, 'investigation'),
        reportId: input.reportId,
        status: definition.initial,
        workflowKey,
        workflowVersion: version,
        pathway: input.pathway,
        workerId: input.workerId,
        supervisorId: input.supervisorId,
        // Increment 133 (F1): the case belongs to the assigned worker's team.
        orgUnitId: await this.users.homeUnit(tx, input.workerId),
        startedAt: tx.now,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (!row) throw new Error('Insert returned nothing');
    for (const p of input.participants) {
      await tx.db.insert(investigationParticipant).values({
        agencyId: tx.actor.agencyId,
        investigationId: row.id,
        personId: p.personId,
        roles: [...p.roles],
        personRole: p.personRole ?? null,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
    }
    // Increment 120 (CJAMS ASSIGNMENTS): dated assignments of the worker and the supervisor.
    await this.assignments.assign(tx, {
      recordType: 'investigation.case',
      recordId: row.id,
      userId: input.workerId,
      responsibility: 'primary',
    });
    await this.assignments.assign(tx, {
      recordType: 'investigation.case',
      recordId: row.id,
      userId: input.supervisorId,
      responsibility: 'supervisor',
    });
    // Increment 88 (CJAMS): everyone on the case is served under CPS and the pathway.
    await this.programs.open(tx, {
      recordType: 'investigation.case',
      recordId: row.id,
      personIds: input.participants.map((p) => p.personId),
      programArea: 'child-protection',
      subProgramArea: `cps-${input.pathway}`,
    });
    // Which timers start is configuration (cps.case-workflow): e.g. risk of harm has neither.
    if (config.faceToFace)
      await startCaseTimer(tx, this.timers, row, {
        key: 'face-to-face',
        label:
          input.responseHours === 0
            ? 'Face-to-face contact (immediate response)'
            : 'Face-to-face contact with alleged victim',
        dueAt: addHours(tx.now, input.responseHours),
        owner: input.workerId,
        ruleRef: input.responseRuleRef,
      });
    if (config.closureTimer) {
      const closure = await closureHours(tx, this.defs, input.pathway);
      await startCaseTimer(tx, this.timers, row, {
        key: 'case-closure',
        label: `Complete the ${caseLabel.toLowerCase() || 'case'}`,
        dueAt: addHours(tx.now, closure.hours),
        owner: input.workerId,
        ruleRef: closure.ref,
      });
    }
    await tx.audit({
      action: 'investigation.opened',
      entityType: INVESTIGATION_RECORD,
      entityId: row.id,
      after: { caseNumber: row.caseNumber, reportId: input.reportId, responseHours: input.responseHours },
    });
    await tx.publish({
      name: INVESTIGATION_EVENTS.opened,
      aggregateId: row.id,
      payload: { reportId: input.reportId },
    });
    return { id: row.id, caseNumber: row.caseNumber };
  }

  async cancel(tx: Tx, id: string, reason: string): Promise<void> {
    const row = await loadInvestigation(tx, id);
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    planTransition(definition, row.status, 'cancel', {
      userId: tx.actor.userId,
      roles: ['intake.report.decide'],
    });
    await saveInvestigation(tx, row, { status: 'cancelled', cancelledReason: reason });
    await this.timers.cancelAll(tx, id);
    // Increment 120: an overridden intake ends the case's assignments.
    await this.assignments.endAll(tx, id, 'case-cancelled');
    await this.programs.endAll(tx, {
      recordType: 'investigation.case',
      recordId: id,
      endReason: 'case-closed',
    });
    await this.approvals.cancelFor(tx, id);
    await tx.audit({
      action: 'investigation.cancelled',
      entityType: INVESTIGATION_RECORD,
      entityId: id,
      after: { reason },
    });
    await tx.publish({ name: INVESTIGATION_EVENTS.cancelled, aggregateId: id, payload: {} });
  }

  /** Stage 3: opening the case accepts the assignment (prototype). */
  accept(actor: ActorContext, id: string, capabilities: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      if (row.workerId !== actor.userId)
        throw new ForbiddenError('Only the assigned worker can accept this case.');
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(definition, row.status, 'accept', {
        userId: actor.userId,
        roles: capabilities,
      });
      const updated = await saveInvestigation(tx, row, { status: plan.to, acceptedAt: tx.now });
      await tx.audit({
        action: 'investigation.accepted',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { status: row.status },
        after: { status: plan.to },
      });
      await tx.publish({ name: INVESTIGATION_EVENTS.accepted, aggregateId: id, payload: {} });
      return updated;
    });
  }

  addParticipant(
    actor: ActorContext,
    id: string,
    input: { personId: string; roles: string[]; personRole?: string | undefined },
    capabilities: readonly string[],
  ) {
    return this.work(actor, id, capabilities, async (tx, row) => {
      await assertCodes(tx, this.codes, [
        { field: 'roles', table: 'participant-role', value: input.roles },
        { field: 'personRole', table: 'person-role', value: input.personRole },
      ]);
      const existing = (await participants(tx, id)).find((p) => p.personId === input.personId);
      if (existing) throw new ValidationError('This person is already on the case.');
      await tx.db.insert(investigationParticipant).values({
        agencyId: actor.agencyId,
        investigationId: id,
        personId: input.personId,
        roles: input.roles,
        personRole: input.personRole ?? null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await this.programs.open(tx, {
        recordType: 'investigation.case',
        recordId: id,
        personIds: [input.personId],
        programArea: 'child-protection',
        subProgramArea: `cps-${row.pathway}`,
      });
      await tx.audit({
        action: 'investigation.participant-added',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: input,
      });
    });
  }

  addRelationship(
    actor: ActorContext,
    id: string,
    input: { personAId: string; personBId: string; type: string; isCaregiver?: boolean | undefined },
    capabilities: readonly string[],
  ) {
    return this.work(actor, id, capabilities, async (tx, row) => {
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'relationship-type', value: input.type }]);
      const onCase = new Set((await participants(tx, id)).map((p) => p.personId));
      if (!onCase.has(input.personAId) || !onCase.has(input.personBId))
        throw new ValidationError('Both people must be on the case.');
      // Relationships "breaking": recording a pair again replaces it, as on the intake and the service
      // case. Adding a row each time left contradictory live rows ("A parent of B" and "A child of B"),
      // which the parent, sibling and caregiver rules read as they are.
      const rel = await this.persons.setRelationship(
        tx,
        input.personAId,
        input.personBId,
        input.type,
        input.isCaregiver ?? false,
      );
      await tx.audit({
        action: 'investigation.relationship-recorded',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: rel,
      });
    });
  }

  /** Stage 9: one finding per allegation, with rationale. */
  recordFinding(
    actor: ActorContext,
    id: string,
    input: { allegationId: string; finding: string; rationale?: string | undefined },
    capabilities: readonly string[],
  ) {
    return this.work(actor, id, capabilities, (tx, row) => this.upsertFinding(tx, row, input));
  }

  /**
   * The finding of one allegation, inserted or replaced (increment 153: also from the CJAMS finding
   * pop-up, which has no rationale; a rationale recorded before is kept when none is sent).
   */
  async upsertFinding(
    tx: Tx,
    row: InvestigationRow,
    input: { allegationId: string; finding: string; rationale?: string | undefined },
  ): Promise<void> {
    const actor = tx.actor;
    const id = row.id;
    await assertFindingsAllowed(tx, this.defs, row);
    await assertCodes(tx, this.codes, [{ field: 'finding', table: 'finding', value: input.finding }]);
    const facts = await this.intake.facts(tx, row.reportId);
    if (!facts.allegations.some((a) => a.id === input.allegationId))
      throw new ValidationError('That allegation is not part of this case.');
    const findingDate = (await this.calendar.today(tx)) as string;
    await tx.db
      .insert(allegationFinding)
      .values({
        agencyId: actor.agencyId,
        investigationId: id,
        allegationId: input.allegationId,
        finding: input.finding,
        rationale: input.rationale ?? '',
        findingDate,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .onConflictDoUpdate({
        target: [allegationFinding.investigationId, allegationFinding.allegationId],
        set: {
          finding: input.finding,
          ...(input.rationale !== undefined ? { rationale: input.rationale } : {}),
          findingDate,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        },
      });
    await tx.audit({
      action: 'investigation.finding-recorded',
      entityType: INVESTIGATION_RECORD,
      entityId: row.id,
      after: input,
    });
  }

  /**
   * Runs casework on an open case the actor may work on. Increment 132 (F4 phase 1): `expected` is
   * the case version from If-Match (checked when sent); every casework command bumps the version.
   */
  async work(
    actor: ActorContext,
    id: string,
    capabilities: readonly string[],
    fn: (tx: Tx, row: InvestigationRow) => Promise<void>,
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, capabilities);
      assertVersion(row.version, expected, 'case');
      if (row.status !== 'open')
        throw new InvalidTransitionError(
          row.status === 'assigned' ? 'Accept the case first.' : 'This case is not open for casework.',
        );
      if (!capabilities.includes('investigation.case.use'))
        throw new ForbiddenError('You can view this case but not work on it.');
      await fn(tx, row);
      await saveInvestigation(tx, row, {});
      return { id };
    });
  }
}
