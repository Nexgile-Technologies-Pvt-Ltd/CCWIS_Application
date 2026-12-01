import { ConcurrencyConflictError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import {
  INTAKE_EVENTS,
  type InvestigationOutcome,
  type InvestigationPort,
  type InvestigationPortBinding,
  type ServiceCasePort,
  type ServiceCasePortBinding,
} from '../intake.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { loadReport, participantsOf, type ReportRow, saveReport } from './report.store.js';
import { reportWorkflowFor, routedWorkflowFor } from './report-config.js';
import { RECORD_TYPE, ReportService } from './report.service.js';
import { ReportSdmService } from './report-sdm.js';
import { serviceCaseForPathway } from './report-roh-routing.js';
import { supervisorStatusFor } from './report-supervisor-status.js';
import { withQuickPersons } from './report-quick-carry.js';

export interface ScreeningDecisionInput {
  readonly decision: 'screen-in' | 'screen-out' | 'return';
  readonly workerId?: string | undefined;
  readonly pathway?: string | undefined;
  readonly responseHours?: number | undefined;
  readonly reason?: string | undefined;
  readonly note?: string | undefined;
  /** Increment 84: why the decision comes after the screening-approval time (2 hours by default). */
  readonly delayReason?: string | undefined;
  /** Increment 174: the worker is the approving supervisor because none was chosen. */
  readonly workerDefaulted?: boolean | undefined;
  /** Increment 190 (ROH-18): the supervisor's Decision "Status" (intake.purpose-fields table). */
  readonly supervisorStatus?: string | undefined;
}

const EVENT = {
  'screen-in': INTAKE_EVENTS.reportScreenedIn,
  'screen-out': INTAKE_EVENTS.reportScreenedOut,
  return: INTAKE_EVENTS.reportReturned,
} as const;

/**
 * Supervisor screening decision (CPS-IR stage 2) and the 5-day override (D1-2). Screening in opens
 * the investigation in the same transaction, through the port the investigation module binds.
 */
@Injectable()
export class ReportDecisionService implements InvestigationPortBinding, ServiceCasePortBinding, OnModuleInit {
  private port: InvestigationPort | null = null;
  private serviceCasePort: ServiceCasePort | null = null;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly reports: ReportService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    private readonly sdm: ReportSdmService,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['intake.screening'],
      decide: async (tx: Tx, request: PendingApproval, decision, note, actor) => {
        if (decision === 'approve') {
          throw new ValidationError(
            'Open the report to choose screen in or screen out, and assign a worker.',
          );
        }
        const row = await loadReport(tx, request.subjectId);
        await this.apply(tx, row, { decision: 'return', note }, actor, false);
      },
    });
  }

  bind(port: InvestigationPort): void {
    this.port = port;
  }

  /** Increment 98: what earlier investigations concluded; empty when the module is not there. */
  investigationHistory(tx: Tx, ids: readonly string[]) {
    return this.port ? this.port.history(tx, ids) : Promise.resolve(new Map<string, InvestigationOutcome>());
  }

  bindServiceCase(port: ServiceCasePort): void {
    // Increment 190 (ROH-27): the report's open quick person cards go to the case it opens.
    this.serviceCasePort = withQuickPersons(port);
  }

  decide(
    actor: ActorContext,
    id: string,
    expectedVersion: number,
    input: ScreeningDecisionInput,
    capabilities: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this report. Reload it.');
      return this.apply(tx, row, input, { userId: actor.userId, roles: capabilities }, true);
    });
  }

  override(
    actor: ActorContext,
    id: string,
    expectedVersion: number,
    input: { action: 'override-screen-out' | 'override-return'; reason: string },
    capabilities: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this report. Reload it.');
      const window = (await this.timers.open(tx, id)).find((t) => t.key === 'override-window');
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const plan = planTransition(
        definition,
        row.status,
        input.action,
        { userId: actor.userId, roles: capabilities },
        (g) => (g === 'within-override-window' ? Boolean(window && window.dueAt > tx.now) : false),
      );
      if (row.investigationId && row.status === 'screened-in') {
        await this.requirePort().cancel(tx, row.investigationId, input.reason);
      }
      if (row.serviceCaseId && row.status === 'screened-in') {
        await this.requireServiceCasePort().cancel(tx, row.serviceCaseId, input.reason);
      }
      const updated = await saveReport(tx, row, {
        status: plan.to,
        decision: input.action === 'override-screen-out' ? 'screen-out' : null,
        decisionReason: input.reason,
        decidedBy: actor.userId,
        decidedAt: tx.now,
      });
      await this.timers.satisfy(tx, id, 'override-window');
      if (plan.to === 'returned')
        await this.reports.startTimer(
          tx,
          row,
          'intake-submission',
          'Resubmit returned intake',
          tx.now,
          row.screenerId,
        );
      await tx.audit({
        action: `report.${input.action}`,
        entityType: RECORD_TYPE,
        entityId: id,
        before: { status: row.status },
        after: { status: plan.to, reason: input.reason },
      });
      await tx.publish({
        name: INTAKE_EVENTS.reportOverridden,
        aggregateId: id,
        payload: { status: plan.to },
      });
      return updated;
    });
  }

  private async apply(
    tx: Tx,
    row: ReportRow,
    input: ScreeningDecisionInput,
    actor: Actor,
    resolveApproval: boolean,
  ): Promise<ReportRow> {
    const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
    // Increment 84 (CJAMS screen-in): with no worker chosen, the case goes to the approving supervisor.
    if (
      input.decision === 'screen-in' &&
      !input.workerId &&
      (await reportWorkflowFor(tx, this.defs, row.purpose)).caseKind === 'investigation'
    )
      input = { ...input, workerId: actor.userId, workerDefaulted: true };
    const guards = { 'worker-chosen': Boolean(input.workerId) };
    const late =
      input.decision !== 'return' &&
      row.submittedAt !== null &&
      tx.now.getTime() - row.submittedAt.getTime() >
        (await this.reports.hours(tx, 'screening-approval')) * 3_600_000;
    if (late && !input.delayReason?.trim()) {
      const message = 'The decision is late: give the reason for the delay.';
      throw new ValidationError(message, [{ field: 'delayReason', code: 'REQUIRED', message }]);
    }
    // Increment 85 (CJAMS BR-INTAKE-022): a decision against the SDM recommendation is explained.
    const againstSdm =
      row.sdmResponseId !== null &&
      input.decision !== 'return' &&
      ((input.decision === 'screen-out') !== (row.recommendedDecision === 'screen-out') ||
        (input.decision === 'screen-in' &&
          input.pathway !== undefined &&
          row.recommendedPathway !== null &&
          input.pathway !== row.recommendedPathway));
    if (againstSdm && !input.note?.trim()) {
      const message = 'The decision differs from the Screening tool recommendation: explain why in the note.';
      throw new ValidationError(message, [{ field: 'note', code: 'REQUIRED', message }]);
    }
    const plan = planTransition(
      definition,
      row.status,
      input.decision,
      actor,
      (g) => guards[g as keyof typeof guards] ?? false,
    );
    if (plan.approvalRequired) assertCanApprove(definition, input.decision, row.screenerId, actor);
    if (resolveApproval)
      await this.approvals.resolve(
        tx,
        row.id,
        plan.approvalRequired ? 'approve' : 'return',
        input.note ?? input.reason,
        actor.roles,
      );
    const changes: Partial<ReportRow> = {
      status: plan.to,
      decidedBy: actor.userId,
      decidedAt: tx.now,
      decisionReason: input.reason ?? input.note ?? null,
      decidedDelayReason: late ? (input.delayReason?.trim() ?? null) : null,
      // prettier-ignore
      supervisorStatus: await supervisorStatusFor(tx, this.defs, this.codes, row.purpose, input.decision, input.supervisorStatus),
    };
    if (input.decision === 'screen-in') Object.assign(changes, await this.screenIn(tx, row, input, actor));
    if (input.decision === 'screen-out') {
      await this.assertScreenOutRequirements(tx, row, input.reason);
      changes.decision = 'screen-out';
    }
    const updated = await saveReport(tx, row, changes);
    if (input.decision === 'return') {
      await this.reports.startTimer(
        tx,
        row,
        'intake-submission',
        'Resubmit returned intake',
        tx.now,
        row.screenerId,
      );
    } else if (definition.transitions.some((t) => t.action.startsWith('override-'))) {
      // Only workflows with an override step get the override window (CPS; not information and referral).
      await this.reports.startTimer(
        tx,
        row,
        'override-window',
        'Override window closes',
        tx.now,
        actor.userId,
      );
    }
    await tx.audit({
      action: `report.${input.decision}`,
      entityType: RECORD_TYPE,
      entityId: row.id,
      before: { status: row.status },
      after: { status: plan.to, ...changes },
    });
    await tx.publish({ name: EVENT[input.decision], aggregateId: row.id, payload: { status: plan.to } });
    return updated;
  }

  /** What a screen-out reason needs on the report first (`intake.screen-out-requirements`; Q17-1). */
  private async assertScreenOutRequirements(tx: Tx, row: ReportRow, reason: string | undefined) {
    if (!reason) return;
    const rule = (await this.defs.decide(tx, 'intake.screen-out-requirements', { reason })).outputs[0];
    const field = String(rule?.['detailsField'] ?? '');
    if (!field) return;
    const answers = row.detailsResponseId
      ? (await this.responses.get(tx, row.detailsResponseId)).answers
      : {};
    const value = answers[field];
    if (value === undefined || value === null || String(value).trim() === '')
      throw new ValidationError(String(rule?.['message'] ?? 'Complete the request details first.'), [
        { field: 'reason', code: 'DETAILS_REQUIRED', message: String(rule?.['message'] ?? field) },
      ]);
  }

  /**
   * Increment 123 (CJAMS): the details answer that sets the sub-program. A list (the in-home
   * sub-types) goes through intake.sub-program-map, first match wins; a single value (kinship) maps
   * through the same table and otherwise is the sub-program itself.
   */
  private async subProgramFor(tx: Tx, caseType: string, answer: unknown): Promise<string | undefined> {
    const values = (Array.isArray(answer) ? answer : [answer]).filter(
      (v): v is string => typeof v === 'string' && v !== '',
    );
    for (const value of values) {
      const mapped = (await this.defs.decide(tx, 'intake.sub-program-map', { caseType, value })).outputs[0]?.[
        'subProgramArea'
      ];
      if (typeof mapped === 'string' && mapped) return mapped;
    }
    return typeof answer === 'string' && answer ? answer : undefined;
  }

  /** Opens the case a screen-in calls for; also used by the override re-decision (increment 100). */
  async screenIn(
    tx: Tx,
    row: ReportRow,
    input: ScreeningDecisionInput,
    actor: Actor,
  ): Promise<Partial<ReportRow>> {
    // Increment 119: the purpose's routing, adjusted by intake.case-routing (ROA-CPS by jurisdiction).
    const config = await routedWorkflowFor(
      tx,
      this.defs,
      row.purpose,
      row.detailsResponseId ? (await this.responses.get(tx, row.detailsResponseId)).answers : null,
    );
    // Purposes that open no case (information and referral, ROA in state) end here: closed at intake.
    if (!config.opensCase) return { decision: 'screen-in' };
    // Requests for services open a service case in the casework module, not an investigation.
    if (config.caseKind === 'service') {
      const participants = await participantsOf(tx, row.id);
      const answers =
        config.subProgramField && row.detailsResponseId
          ? (await this.responses.get(tx, row.detailsResponseId)).answers
          : {};
      // Increment 175: the first of the listed fields with an answer (kinship: the I&R Sub Type).
      const field = config.subProgramField
        .split(',')
        .find((f) => answers[f] !== undefined && answers[f] !== '');
      const subProgram = await this.subProgramFor(tx, config.caseType, field ? answers[field] : undefined);
      const opened = await this.requireServiceCasePort().open(tx, {
        reportId: row.id,
        caseType: config.caseType,
        subProgramArea: subProgram,
        supervisorId: actor.userId,
        workerId: input.workerId,
        participants: participants.map((p) => ({
          personId: p.personId,
          roles: p.roles,
          personRole: p.personRole,
        })),
      });
      return { decision: 'screen-in', serviceCaseId: opened.id };
    }
    // The pathway picks the case workflow through the `cps.case-workflow` table (investigation module).
    const pathway = input.pathway ?? row.recommendedPathway ?? 'ir';
    const screening = await this.reports.screening(tx, row);
    const eligibility = (
      await this.defs.decide(tx, 'cps.pathway-eligibility', {
        pathway,
        onlyRiskOfHarm: screening.onlyRiskOfHarm,
      })
    ).outputs[0];
    if (eligibility?.['allowed'] === false)
      throw new ValidationError(String(eligibility['message']), [
        { field: 'pathway', code: 'PATHWAY_NOT_ALLOWED', message: String(eligibility['message']) },
      ]);
    const responseHours = input.responseHours ?? row.recommendedResponseHours ?? 120;
    // Increment 174 (CJAMS): risk of harm (and SEN) opens a service case, not a CPS case.
    const service = await serviceCaseForPathway(
      tx,
      { defs: this.defs, sdm: this.sdm, port: () => this.requireServiceCasePort() },
      row,
      {
        pathway,
        responseHours,
        supervisorId: actor.userId,
        workerId: input.workerDefaulted ? undefined : input.workerId,
      },
    );
    if (service) return { decision: 'screen-in', pathway, responseHours, serviceCaseId: service.id };
    const participants = await participantsOf(tx, row.id);
    const opened = await this.requirePort().open(tx, {
      reportId: row.id,
      pathway,
      workerId: input.workerId ?? actor.userId,
      supervisorId: actor.userId,
      responseHours,
      responseRuleRef: row.screeningRuleRef ?? 'manual',
      participants: participants.map((p) => ({
        personId: p.personId,
        roles: p.roles,
        personRole: p.personRole,
      })),
    });
    return { decision: 'screen-in', pathway, responseHours, investigationId: opened.id };
  }

  private requireServiceCasePort(): ServiceCasePort {
    if (!this.serviceCasePort) throw new InvalidTransitionError('The casework module is not available');
    return this.serviceCasePort;
  }

  private requirePort(): InvestigationPort {
    if (!this.port) throw new InvalidTransitionError('The investigation module is not available');
    return this.port;
  }
}
