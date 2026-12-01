import { InvalidTransitionError } from '@ccwis/contracts';
import { timer } from '@ccwis/db';
import { FINDING_ORDER, refreshRetention } from './retention.js';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CASE_ASSIGNMENTS, type CaseAssignments } from '../../workflow/workflow.api.js';
import { PROGRAM_ASSIGNMENTS, type ProgramAssignments } from '../../person/person.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { faceToFaceRequired, faceToFaceSeen } from './face-to-face.js';
import {
  ORG_UNITS,
  type OrgUnitReader,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD, type Prerequisite } from '../investigation.api.js';
import { addHours, caseWorkflowFor, hoursFor, startCaseTimer } from './case-timers.js';
import { CompletionChoices, personsConfirmedCheck } from './case-persons.js';
import { optionalAssessmentChecks } from './optional-assessments.js';
import { REQUIRED_ASSESSMENT, requiredAssessmentChecks } from './required-assessments.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { categories } from '../../workflow/workflow.api.js';
import {
  assertCanSee,
  assessments,
  findings,
  type InvestigationRow,
  loadInvestigation,
  participants,
  requests,
  saveInvestigation,
} from './investigation.store.js';

/** Case completion, appeal and expungement (CPS-IR stages 10–12). */
@Injectable()
export class CompletionService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly choices: CompletionChoices,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(ORG_UNITS) private readonly orgUnits: OrgUnitReader,
  ) {}

  private get readers() {
    return { defs: this.defs, codes: this.codes, orgUnits: this.orgUnits };
  }

  onModuleInit(): void {
    this.registry.register({
      kinds: ['investigation.completion'],
      decide: (tx, r, d, n, a) => this.decideCompletion(tx, r, d, n, a),
    });
  }

  /**
   * The completion checklist, evaluated live; the same answers are the workflow guards. Only the
   * checks the record's workflow names as completion guards are shown (CPS-IR and CPS-AR stage 10).
   */
  async prerequisites(tx: Tx, row: InvestigationRow, delayedClosureReason?: string): Promise<Prerequisite[]> {
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    const guards = new Set(definition.transitions.find((t) => t.action === 'request-completion')?.guards);
    const all = [
      ...(await this.allChecks(tx, row, delayedClosureReason)),
      await personsConfirmedCheck(tx, this.defs, row),
    ];
    // Increment 154: the optional items (CJAMS "Approved CANS-F") are shown but never required.
    return [
      ...all.filter((c) => guards.has(c.key)),
      ...(guards.size ? await optionalAssessmentChecks(tx, this.defs, this.codes, row.id) : []),
      // Increment 206 (Q2): what the case's office requires (the substance use screening list).
      ...(guards.size ? await requiredAssessmentChecks(tx, this.readers, row) : []),
    ];
  }

  private async allChecks(
    tx: Tx,
    row: InvestigationRow,
    delayedClosureReason?: string,
  ): Promise<Prerequisite[]> {
    const config = await caseWorkflowFor(tx, this.defs, row.pathway);
    const decided = await this.assessmentsDecided(tx, row);
    const people = await participants(tx, row.id);
    const victims = people.filter((p) => p.roles.includes('alleged-victim')).map((p) => p.personId);
    const household = await this.assessmentCoverage(
      tx,
      row,
      await this.householdChildren(tx, people, victims),
    );
    const facts = await this.intake.facts(tx, row.reportId);
    // Increment 89: the contact types that count are configuration (investigation.face-to-face-types),
    // and an attempted contact does not count. Increment 121: who must be seen is configuration too.
    const seen = await faceToFaceSeen(tx, this.defs, row.id);
    const mustSee = await faceToFaceRequired(
      tx,
      this.defs,
      this.persons,
      await this.calendar.today(tx),
      people,
    );
    const done = await this.assessmentCoverage(tx, row, victims);
    const pairs = this.victimMaltreatorPairs(facts);
    const rels = await this.persons.relationshipsAmong(tx, pairs.flat());
    const related = pairs.filter(([v, m]) =>
      rels.some((r) => (r.personAId === v && r.personBId === m) || (r.personAId === m && r.personBId === v)),
    );
    const found = new Set((await findings(tx, row.id)).map((f) => f.allegationId));
    const timersAll = await tx.db
      .select()
      .from(timer)
      .where(and(eq(timer.recordId, row.id), eq(timer.key, 'face-to-face')));
    const late = timersAll.some(
      (t) =>
        (t.status === 'satisfied' && t.satisfiedAt && t.satisfiedAt > t.dueAt) ||
        (t.status === 'open' && t.dueAt < tx.now),
    );
    const overdueApproved = (await requests(tx, row.id)).some(
      (r) => r.kind === 'overdue-reason' && r.status === 'approved',
    );
    const closure = (await this.timers.open(tx, row.id)).find((t) => t.key === 'case-closure');
    const pastClosure = Boolean(closure && closure.dueAt < tx.now);
    return [
      {
        key: 'face-to-face-done',
        label:
          'Face-to-face contact with the alleged victims, the initial contact caregiver and the children in the household',
        met: mustSee.every((p) => seen.has(p)),
        detail: `${mustSee.filter((p) => seen.has(p)).length} of ${mustSee.length} seen`,
      },
      {
        key: 'assessments-approved',
        label: 'Approved safety assessment for each alleged victim and an approved risk assessment',
        met: done.met,
        detail: done.detail,
      },
      {
        key: 'household-assessments-approved',
        label:
          'Approved safety assessment for each alleged victim and child in the household, and an approved risk assessment',
        met: household.met,
        detail: household.detail,
      },
      {
        key: 'relationships-recorded',
        label: 'Relationship of each alleged victim to the alleged maltreator recorded',
        met: related.length === pairs.length,
        detail: `${related.length} of ${pairs.length} recorded`,
      },
      {
        key: 'findings-recorded',
        label: 'A finding for every allegation',
        met: facts.allegations.every((a) => found.has(a.id)),
        detail: `${found.size} of ${facts.allegations.length} recorded`,
      },
      ...['summary-recorded', 'ar-summary-recorded'].map((key) => ({
        // 'ar-summary-recorded' is the guard name in cps-ar.assessment v1; later versions use the generic one.
        key,
        label: `${config.summaryLabel || 'Case summary'} recorded`,
        met: Boolean(row.summaryResponseId),
        detail: row.summaryResponseId ? 'Recorded' : 'Missing',
      })),
      {
        key: 'assessments-decided',
        label: 'At least one approved assessment, and none waiting for the supervisor',
        met: decided.met,
        detail: decided.detail,
      },
      {
        key: 'overdue-reasons-approved',
        label: 'Overdue reason approved for a late face-to-face contact',
        met: !late || overdueApproved,
        detail: late ? (overdueApproved ? 'Approved' : 'Required: contact was late') : 'Not needed',
      },
      {
        key: 'delayed-closure-reason',
        label: 'Reason given for closing after the deadline',
        met: !pastClosure || Boolean(delayedClosureReason?.trim()),
        detail: pastClosure ? 'Required: past the closure deadline' : 'Not needed',
      },
    ];
  }

  requestCompletion(
    actor: ActorContext,
    id: string,
    input: {
      delayedClosureReason?: string | undefined;
      note?: string | undefined;
      /** Increment 90 (CJAMS Status/Disposition): the recommendation and the supervisor it goes to. */
      recommendation?: string | undefined;
      /** Increment 153 (CJAMS "Status *"): cps-completion-status code. */
      status?: string | undefined;
      supervisorId?: string | undefined;
    },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      await this.choices.check(tx, row, actor.userId, input);
      const checks = await this.prerequisites(tx, row, input.delayedClosureReason);
      const missing = checks.find((c) => c.key.startsWith(REQUIRED_ASSESSMENT) && !c.met);
      if (missing)
        throw new InvalidTransitionError(`${missing.label} is required before the case is completed.`);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(
        definition,
        row.status,
        'request-completion',
        { userId: actor.userId, roles: caps },
        (g) => checks.find((c) => c.key === g)?.met ?? false,
      );
      const disposition = await this.disposition(tx, row);
      const updated = await saveInvestigation(tx, row, {
        status: plan.to,
        disposition,
        delayedClosureReason: input.delayedClosureReason ?? null,
        completionNote: input.note ?? null,
        recommendation: input.recommendation ?? null,
        completionStatus: input.status ?? null,
      });
      const due = await hoursFor(tx, this.defs, 'case-request-approval');
      await this.approvals.submit(tx, {
        subjectType: INVESTIGATION_RECORD,
        subjectId: id,
        recordType: INVESTIGATION_RECORD,
        recordId: id,
        kind: 'investigation.completion',
        title: `Case completion · ${row.caseNumber}`,
        summary: `Disposition: ${disposition}`,
        dueAt: addHours(tx.now, due.hours),
        assignedTo: input.supervisorId ?? null,
        // Video 1 f0266 (CJAMS DECISION grid row): Status, Recommendation and the Review Comments.
        details: {
          ...(input.status ? { status: input.status } : {}),
          ...(input.recommendation ? { recommendation: input.recommendation } : {}),
          ...(input.note ? { comments: input.note } : {}),
        },
      });
      await tx.audit({
        action: 'investigation.completion-requested',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { status: row.status },
        after: { status: plan.to, disposition },
      });
      await tx.publish({
        name: INVESTIGATION_EVENTS.completionRequested,
        aggregateId: id,
        payload: { disposition },
      });
      return updated;
    });
  }

  private async decideCompletion(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const row = await loadInvestigation(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    if (decision === 'return') {
      const plan = planTransition(definition, row.status, 'reject-completion', actor);
      await saveInvestigation(tx, row, { status: plan.to });
      await tx.audit({
        action: 'investigation.completion-returned',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { status: plan.to, note },
      });
      return;
    }
    const plan = planTransition(definition, row.status, 'approve-completion', actor);
    assertCanApprove(definition, 'approve-completion', request.submittedBy, actor);
    // Expungement and appeal apply only where the record's workflow has those steps (not AR).
    const has = (action: string) => definition.transitions.some((t) => t.action === action);
    // Increment 172: each allegation's retention date (per maltreator); the case's is the latest.
    const expungement = has('expunge')
      ? await refreshRetention(tx, { defs: this.defs, intake: this.intake, calendar: this.calendar }, row)
      : null;
    const eligible = expungement?.eligible ?? null;
    await saveInvestigation(tx, row, {
      status: plan.to,
      completedAt: tx.now,
      expungementEligibleOn: eligible,
      expungementRuleRef: expungement?.ref ?? null,
    });
    await this.timers.satisfy(tx, row.id, 'case-closure');
    await this.timers.cancelAll(tx, row.id);
    // Increment 120 (CJAMS: approving completion end-dates every caseworker assignment).
    await this.assignments.endAll(tx, row.id, 'case-closed');
    await this.programs.endAll(tx, {
      recordType: 'investigation.case',
      recordId: row.id,
      endReason: 'case-closed',
    });
    if (has('assign-appeal') && row.disposition !== 'ruled-out') {
      const appealWindow = await hoursFor(tx, this.defs, 'appeal-visibility');
      await startCaseTimer(tx, this.timers, row, {
        key: 'appeal-visibility',
        label: 'Appeal window closes',
        dueAt: addHours(tx.now, appealWindow.hours),
        owner: row.supervisorId,
        ruleRef: appealWindow.ref,
      });
    }
    await tx.audit({
      action: 'investigation.completed',
      entityType: INVESTIGATION_RECORD,
      entityId: row.id,
      before: { status: row.status },
      after: { status: plan.to, disposition: row.disposition, expungementEligibleOn: eligible, note },
    });
    await tx.publish({
      name: INVESTIGATION_EVENTS.completed,
      aggregateId: row.id,
      payload: { disposition: row.disposition },
    });
  }

  /** Worst finding first; a workflow without findings (AR) completes with no finding. */
  private async disposition(tx: Tx, row: InvestigationRow): Promise<string> {
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    if (!definition.transitions.some((t) => t.guards?.includes('findings-recorded'))) return 'no-finding';
    const all = (await findings(tx, row.id)).map((f) => f.finding);
    return FINDING_ORDER.find((o) => all.includes(o)) ?? 'ruled-out';
  }

  private async assessmentCoverage(
    tx: Tx,
    row: InvestigationRow,
    victims: string[],
  ): Promise<{ met: boolean; detail: string }> {
    const approved = (await assessments(tx, row.id)).filter((a) => a.status === 'approved');
    // Increment 91: SAFE-C counts as safety and MFIRA as risk (assessment.catalogue).
    const cat = await categories(
      tx,
      this.defs,
      approved.map((a) => a.type),
    );
    const safetyFor = new Set(
      // Increment 147: one SAFE-C covers every child in its child grid.
      approved
        .filter((a) => cat.get(a.type) === 'safety')
        .flatMap((a) => (a.childPersonIds.length ? a.childPersonIds : [a.childPersonId])),
    );
    const safetyDone = victims.filter((v) => safetyFor.has(v)).length;
    const risk = approved.some((a) => cat.get(a.type) === 'risk');
    return {
      met: safetyDone === victims.length && risk,
      detail: `Safety ${safetyDone} of ${victims.length}; risk ${risk ? 'approved' : 'missing'}`,
    };
  }

  /** Risk of harm closure: assessments guide the plan, so all must be decided and one approved. */
  private async assessmentsDecided(tx: Tx, row: InvestigationRow): Promise<{ met: boolean; detail: string }> {
    const all = await assessments(tx, row.id);
    const approved = all.filter((a) => a.status === 'approved').length;
    const waiting = all.filter((a) => a.status === 'submitted').length;
    return { met: approved > 0 && waiting === 0, detail: `${approved} approved; ${waiting} waiting` };
  }

  /** Alleged victims plus household members under 18 on the agency's today (CPS-AR stage 5). */
  private async householdChildren(
    tx: Tx,
    people: Awaited<ReturnType<typeof participants>>,
    victims: string[],
  ): Promise<string[]> {
    const members = people.filter((p) => p.roles.includes('household-member')).map((p) => p.personId);
    const today = await this.calendar.today(tx);
    const minors = (await this.persons.summaries(tx, members))
      .filter((p) => p.birthDate !== null && ageOn(p.birthDate, today) < 18)
      .map((p) => p.id);
    return [...new Set([...victims, ...minors])];
  }

  private victimMaltreatorPairs(facts: Awaited<ReturnType<IntakeReader['facts']>>): [string, string][] {
    const byId = new Map(facts.participants.map((p) => [p.id, p.personId]));
    const pairs = facts.allegations.map(
      (a) =>
        [byId.get(a.victimParticipantId) ?? '', byId.get(a.maltreatorParticipantId) ?? ''] as [
          string,
          string,
        ],
    );
    return [...new Map(pairs.map((p) => [p.join(':'), p])).values()];
  }
}
