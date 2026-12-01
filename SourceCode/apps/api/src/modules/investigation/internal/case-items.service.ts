import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseRequest, investigation } from '@ccwis/db';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  addHours,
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
import { PROGRAM_ASSIGNMENTS, type ProgramAssignments } from '../../person/person.api.js';
import { CASE_REQUEST_WORKFLOW, INVESTIGATION_RECORD } from '../investigation.api.js';
import {
  type CaseConnectResult,
  caseConnectLink,
  type CaseConnectStatus,
  chooseConnectTarget,
  connectBlocking,
  connectRequestToDecide,
  hasUnsafeChild,
  pendingConnectRequest,
  UNSAFE_REQUIRED,
} from './case-connect.js';
import { caseWorkflowFor, closureHours, hoursFor } from './case-timers.js';
import { InvestigationService } from './investigation.service.js';
import {
  assertCanSee,
  type InvestigationRow,
  loadInvestigation,
  saveInvestigation,
} from './investigation.store.js';

/** casework.case-config row for an ongoing case opened from an investigation. */
const CHILD_PROTECTION_CASE = 'child-protection';

export type CaseRequestKind = 'overdue-reason' | 'pathway-change' | 'service-connection';

const REQUEST_TITLES: Record<CaseRequestKind, string> = {
  'overdue-reason': 'Overdue reason',
  'pathway-change': 'Pathway change',
  'service-connection': 'Service case connection',
};

/**
 * Items that need the supervisor (CPS-IR stages 4–7): overdue reasons, pathway changes and
 * service-case connections (assessments: cps-assessments.service.ts, increment 147). Each is submitted to the one approval queue (D1-1).
 */
@Injectable()
export class CaseItemsService implements OnModuleInit {
  constructor(
    private readonly cases: InvestigationService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(SERVICE_CASES) private readonly serviceCases: ServiceCases,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
    private readonly uow: UnitOfWork,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['investigation.case-request'],
      decide: (tx, r, d, n, a) => this.decideRequest(tx, r, d, n, a),
      // Increment 225 (OOH-D-5): a Case Connect review opens the case with the supervisor's Case
      // Connect dialog (`?connect=<request id>`); the other requests keep the case page.
      link: caseConnectLink,
    });
  }

  /**
   * The case summary that closes a case instead of findings (CPS-AR summary, ROH closure checklist):
   * the form is configured per pathway in cps.case-workflow; one response, replaced on each save.
   */
  saveSummary(
    actor: ActorContext,
    id: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    const save = async (tx: Tx, row: InvestigationRow) => {
      const config = await caseWorkflowFor(tx, this.defs, row.pathway);
      if (!config.summaryForm)
        throw new ValidationError(`A ${config.caseLabel.toLowerCase()} has no case summary.`);
      const { definition, version } = await this.validated(tx, config.summaryForm, answers);
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: INVESTIGATION_RECORD,
        subjectId: id,
        answers,
      });
      // work() bumps the case version after this callback, so only the column is set here.
      await tx.db
        .update(investigation)
        .set({ summaryResponseId: responseId })
        .where(eq(investigation.id, row.id));
      await tx.audit({
        action: 'investigation.summary-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        after: { form: `${definition.key}@v${version}` },
      });
    };
    return this.cases.work(actor, id, caps, save, expected);
  }

  /** The same pathway eligibility table screening uses (e.g. risk of harm only for ROH-only reports). */
  private async assertPathwayAllowed(tx: Tx, reportId: string, pathway: string): Promise<void> {
    const facts = await this.intake.facts(tx, reportId);
    const categories = await Promise.all(
      facts.allegations.map(
        async (a) =>
          (await this.defs.decide(tx, 'cps-ir.maltreatment-category', { type: a.type })).outputs[0]?.[
            'category'
          ],
      ),
    );
    const onlyRiskOfHarm = categories.length > 0 && categories.every((c) => c === 'risk-of-harm');
    const out = (await this.defs.decide(tx, 'cps.pathway-eligibility', { pathway, onlyRiskOfHarm }))
      .outputs[0];
    if (out?.['allowed'] === false) throw new ValidationError(String(out['message']));
  }

  /** Validates answers with the same form engine the browser runs, against live code tables. */
  private async validated(tx: Tx, formKey: string, answers: FormResponse) {
    const form = await this.defs.form(tx, formKey);
    const options = new Map<string, string[]>();
    for (const f of form.definition.sections.flatMap((s) => s.fields)) {
      if (f.codeTable && !options.has(f.codeTable))
        options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
    }
    const problems = validateResponse(form.definition, answers, (t) => options.get(t) ?? []);
    if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
    return form;
  }

  /** Stages 4, 6, 7: overdue reason, pathway change, service-case connection. */
  submitRequest(
    actor: ActorContext,
    id: string,
    input: {
      kind: CaseRequestKind;
      reasonCode?: string | undefined;
      note: string;
      toValue?: string | undefined;
      existingCaseId?: string | undefined;
    },
    caps: readonly string[],
  ) {
    // Increment 225 (OOH-D-1): the Case Connect confirmation sends no note; the others need one.
    if (input.kind !== 'service-connection' && input.note.trim().length < 5)
      throw new ValidationError('Tell your supervisor why.', [
        { field: 'note', code: 'TOO_SHORT', message: 'At least 5 characters' },
      ]);
    return this.cases.work(actor, id, caps, async (tx, row) => {
      if (input.kind === 'pathway-change') {
        if (!input.reasonCode) throw new ValidationError('Choose a reason for the pathway change.');
        if (!input.toValue || input.toValue === row.pathway)
          throw new ValidationError('Choose the pathway to change to.');
        await assertCodes(tx, this.codes, [
          { field: 'reasonCode', table: 'pathway-change-reason', value: input.reasonCode },
        ]);
        await caseWorkflowFor(tx, this.defs, input.toValue);
        await this.assertPathwayAllowed(tx, row.reportId, input.toValue);
      }
      if (input.kind === 'service-connection') {
        await this.assertNotConnected(tx, row.reportId);
        await this.assertConnectAllowed(tx, row.reportId, input.existingCaseId);
      }
      // Increment 127: one open request of a kind per case (a double submit queued two approvals).
      const [open] = await tx.db
        .select({ id: caseRequest.id })
        .from(caseRequest)
        .where(
          and(
            eq(caseRequest.investigationId, id),
            eq(caseRequest.kind, input.kind),
            eq(caseRequest.status, 'submitted'),
          ),
        )
        .limit(1);
      if (open)
        throw new InvalidTransitionError(
          `A ${REQUEST_TITLES[input.kind].toLowerCase()} request is already waiting for your supervisor.`,
        );
      const definition = await this.defs.currentWorkflow(tx, CASE_REQUEST_WORKFLOW);
      const plan = planTransition(definition.definition, 'draft', 'submit', {
        userId: actor.userId,
        roles: caps,
      });
      const [created] = await tx.db
        .insert(caseRequest)
        .values({
          agencyId: actor.agencyId,
          investigationId: id,
          kind: input.kind,
          status: plan.to,
          reasonCode: input.reasonCode ?? null,
          note: input.note,
          fromValue: input.kind === 'pathway-change' ? row.pathway : null,
          toValue:
            input.kind === 'service-connection' ? (input.existingCaseId ?? null) : (input.toValue ?? null),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: caseRequest.id });
      if (!created) throw new Error('Insert returned nothing');
      const due = await hoursFor(tx, this.defs, 'case-request-approval');
      await this.approvals.submit(tx, {
        // Increment 117: the request kind in the subject, so the inbox names the event (CJAMS: Case
        // Connect Review, Pathway Change Review, Overdue Reason Review).
        subjectType: `investigation.case-request.${input.kind}`,
        subjectId: created.id,
        recordType: INVESTIGATION_RECORD,
        recordId: id,
        kind: 'investigation.case-request',
        title: `${REQUEST_TITLES[input.kind]} · ${row.caseNumber}`,
        summary:
          input.note.slice(0, 140) ||
          (input.kind === 'service-connection' ? 'Request to open a service case.' : ''),
        dueAt: addHours(tx.now, due.hours),
      });
      await tx.audit({
        action: `investigation.${input.kind}-submitted`,
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        after: { requestId: created.id, reasonCode: input.reasonCode, note: input.note },
      });
    });
  }

  private async decideRequest(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const [row] = await tx.db.select().from(caseRequest).where(eq(caseRequest.id, request.subjectId));
    if (!row) throw new NotFoundError('Request not found');
    if (row.status !== 'submitted') throw new InvalidTransitionError('This request has already been decided');
    await this.checkCaseRequestDecision(tx, decision, request.submittedBy, actor);
    const status = decision === 'approve' ? 'approved' : 'returned';
    await tx.db
      .update(caseRequest)
      .set({ status, updatedBy: actor.userId, updatedAt: tx.now, version: row.version + 1 })
      .where(eq(caseRequest.id, row.id));
    if (status === 'approved' && row.kind === 'pathway-change' && row.toValue) {
      await this.changePathway(tx, row.investigationId, row.toValue);
    }
    if (status === 'approved' && row.kind === 'service-connection') {
      await this.openServiceCase(tx, row.investigationId, actor, row.toValue);
    }
    await tx.audit({
      action: `investigation.${row.kind}-${status}`,
      entityType: INVESTIGATION_RECORD,
      entityId: row.investigationId,
      after: { requestId: row.id, note },
    });
  }

  /** One connected service case per report at a time (a closed one can be reopened instead). */
  private async assertNotConnected(tx: Tx, reportId: string): Promise<void> {
    const existing = await this.serviceCases.forReport(tx, reportId);
    if (existing)
      throw new InvalidTransitionError(
        `This investigation is already connected to service case ${existing.caseNumber}.`,
      );
  }

  /**
   * Increment 8, flow 1 (Q8-2): an approved connection opens an ongoing child-protection service
   * case for the same report and its people, "to be assigned" with the approving supervisor.
   */
  private async openServiceCase(
    tx: Tx,
    investigationId: string,
    actor: Actor,
    existingCaseId?: string | null,
  ): Promise<void> {
    const row = await loadInvestigation(tx, investigationId);
    await this.assertNotConnected(tx, row.reportId);
    const facts = await this.intake.facts(tx, row.reportId);
    const participants = facts.participants.map((p) => ({ personId: p.personId, roles: p.roles }));
    // Increment 178 (FD 16 ¶2-3): connect to the family's existing service case instead of a new one.
    const opened =
      existingCaseId && this.serviceCases.connect
        ? await this.serviceCases.connect(tx, existingCaseId, row.reportId, participants)
        : await this.serviceCases.open(tx, {
            reportId: row.reportId,
            caseType: CHILD_PROTECTION_CASE,
            supervisorId: actor.userId,
            participants,
          });
    await tx.audit({
      action: 'investigation.service-case-connected',
      entityType: INVESTIGATION_RECORD,
      entityId: investigationId,
      after: { serviceCaseId: opened.id, caseNumber: opened.caseNumber },
    });
  }

  /**
   * Increment 178 (Case Connect): the unsafe SAFE-C precondition is a setting
   * (`investigation.case-connect-prerequisites`, product default not blocking: FD 16 allows Case
   * Connect for services alone); an existing case must be one of the family's open cases.
   */
  private async assertConnectAllowed(tx: Tx, reportId: string, existingCaseId?: string): Promise<void> {
    if ((await connectBlocking(tx, this.defs)) && !(await hasUnsafeChild(tx, reportId)))
      throw new InvalidTransitionError(UNSAFE_REQUIRED);
    if (!existingCaseId) return;
    const people = (await this.intake.facts(tx, reportId)).participants.map((p) => p.personId);
    const family = (await this.serviceCases.connectable?.(tx, people)) ?? [];
    if (!family.some((c) => c.id === existingCaseId))
      throw new ValidationError('Choose an open service case of this family.', [
        { field: 'existingCaseId', code: 'NOT_FAMILY_CASE', message: 'Not an open case of this family' },
      ]);
  }

  /**
   * Increment 225 (OOH-D-1, OOH-D-2): the Case Connect dialog's facts, for the worker (may a request
   * be sent, is the precondition met) and for the supervisor (the request and the family's cases).
   */
  connectStatus(actor: ActorContext, id: string, caps: readonly string[]): Promise<CaseConnectStatus> {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      const connected = await this.serviceCases.forReport(tx, row.reportId);
      const people = (await this.intake.facts(tx, row.reportId)).participants.map((p) => p.personId);
      return {
        connected: connected
          ? { id: connected.id, caseNumber: connected.caseNumber, status: connected.status }
          : null,
        request: await pendingConnectRequest(tx, id, actor.userId),
        unsafeAssessment: await hasUnsafeChild(tx, row.reportId),
        blocking: await connectBlocking(tx, this.defs),
        familyCases: connected ? [] : ((await this.serviceCases.connectable?.(tx, people)) ?? []),
      };
    });
  }

  /**
   * Increment 225 (OOH-D-5; Q-10): the supervisor's Case Connect on the case page — a new service
   * case or one of the family's open cases — approves the request as the queue would (PR3: not
   * one's own), and returns the case so Assign Service Case can open for it.
   */
  connectDecision(
    actor: ActorContext,
    id: string,
    requestId: string,
    input: { existingCaseId?: string | null | undefined; note?: string | undefined },
    caps: readonly string[],
  ): Promise<CaseConnectResult> {
    return this.uow.run(actor, async (tx) => {
      const inv = await loadInvestigation(tx, id);
      assertCanSee(inv, actor, caps);
      if (!caps.includes('investigation.case.approve'))
        throw new ForbiddenError('Only a supervisor decides a Case Connect request.');
      const row = await connectRequestToDecide(tx, id, requestId);
      const existingCaseId = input.existingCaseId ?? null;
      if (existingCaseId) await this.assertConnectAllowed(tx, inv.reportId, existingCaseId);
      await chooseConnectTarget(tx, row, existingCaseId);
      const pending = await this.approvals.pendingFor(tx, row.id);
      if (!pending) throw new InvalidTransitionError('This request is not waiting for a supervisor.');
      // The queue's request is closed here, and the decision applied as the queue would apply it.
      await this.approvals.resolve(tx, row.id, 'approve', input.note, caps);
      await this.decideRequest(
        tx,
        { subjectId: row.id, submittedBy: pending.submittedBy } as PendingApproval,
        'approve',
        input.note,
        { userId: actor.userId, roles: caps },
      );
      const opened = await this.serviceCases.forReport(tx, inv.reportId);
      if (!opened) throw new Error('The approved request connected no service case');
      return {
        serviceCaseId: opened.id,
        caseNumber: opened.caseNumber,
        created: !existingCaseId,
        awaitingAssignment: opened.status === 'to-be-assigned',
      };
    });
  }

  /** Increment 178: the family's open service cases a CPS case can connect to. */
  async connectable(actor: ActorContext, id: string, caps: readonly string[]) {
    let found: CaseConnectStatus['familyCases'] = [];
    await this.cases.work(actor, id, caps, async (tx, row) => {
      const people = (await this.intake.facts(tx, row.reportId)).participants.map((p) => p.personId);
      found = (await this.serviceCases.connectable?.(tx, people)) ?? [];
    });
    return found;
  }

  /** An approved pathway change moves the case to that pathway's current case workflow. */
  private async changePathway(tx: Tx, investigationId: string, pathway: string): Promise<void> {
    const inv = await loadInvestigation(tx, investigationId);
    const { workflowKey } = await caseWorkflowFor(tx, this.defs, pathway);
    const { definition, version } = await this.defs.currentWorkflow(tx, workflowKey);
    if (!definition.states.some((s) => s.key === inv.status))
      throw new InvalidTransitionError(`A case in status ${inv.status} cannot change pathway.`);
    await saveInvestigation(tx, inv, { pathway, workflowKey, workflowVersion: version });
    // Increment 118 (CJAMS audit): the people move to the new pathway's program (CPS / Investigative
    // Response or Alternative Response), and the completion clock follows the new pathway.
    await this.programs.moveAll(tx, {
      recordType: 'investigation.case',
      recordId: inv.id,
      programArea: 'child-protection',
      subProgramArea: `cps-${pathway}`,
    });
    const closure = (await this.timers.open(tx, inv.id)).find((t) => t.key === 'case-closure');
    if (closure) {
      const hours = await closureHours(tx, this.defs, pathway);
      await this.timers.reschedule(
        tx,
        inv.id,
        'case-closure',
        addHours(inv.startedAt, hours.hours),
        hours.ref,
      );
    }
  }

  private async checkCaseRequestDecision(
    tx: Tx,
    decision: ApprovalDecision,
    submittedBy: string,
    actor: Actor,
  ): Promise<void> {
    const { definition } = await this.defs.currentWorkflow(tx, CASE_REQUEST_WORKFLOW);
    if (decision === 'approve') {
      planTransition(definition, 'submitted', 'approve', actor);
      assertCanApprove(definition, 'approve', submittedBy, actor);
    } else {
      planTransition(definition, 'submitted', 'return', actor);
    }
  }
}
