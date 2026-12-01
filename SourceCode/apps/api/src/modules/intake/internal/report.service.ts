import { ConcurrencyConflictError, ValidationError } from '@ccwis/contracts';
import { allegation, report, reportParticipant } from '@ccwis/db';
import { type Actor, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  ORG_UNITS,
  type OrgUnitReader,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import {
  assertPatchFields,
  decisionChoices,
  type DraftPatch,
  narrativeChanges,
  reportDecisionRows,
  submissionDetails,
} from './report-fields.js';
import {
  addHours,
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INTAKE_EVENTS } from '../intake.api.js';
import { purposeFields, reportWorkflowFor, submitChecks } from './report-config.js';
import { ReportSdmService } from './report-sdm.js';
import { assertDetailSettings } from './report-roa.js';
import { assertReportEditable, assertSubmitChoices, recommendationFields } from './report-editable.js';
import { allegationsOf, loadReport, participantsOf, type ReportRow, saveReport } from './report.store.js';
import { screen, type ScreeningResult } from './screening.js';

export type { DraftPatch } from './report-fields.js';

export const RECORD_TYPE = 'intake.report';

/** Report drafting, screening and submission (CPS-IR stage 1). Decisions live in report-decision.ts. */
@Injectable()
export class ReportService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    private readonly sdm: ReportSdmService,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  create(
    actor: ActorContext,
    input: { channel: string; purpose?: string | undefined; receivedAt?: string | undefined },
  ): Promise<ReportRow> {
    return this.uow.run(actor, async (tx) => {
      const purpose = input.purpose ?? 'cps';
      await assertCodes(tx, this.codes, [
        { field: 'channel', table: 'report-channel', value: input.channel },
        { field: 'purpose', table: 'intake-purpose', value: purpose },
      ]);
      const { workflowKey } = await reportWorkflowFor(tx, this.defs, purpose); // intake.report-workflow
      const { definition, version } = await this.defs.currentWorkflow(tx, workflowKey);
      const receivedAt = input.receivedAt ? new Date(input.receivedAt) : tx.now;
      // Increment 126 (CJAMS): the jurisdiction starts as the worker's own county (their team's).
      const county =
        (await this.users.withCapability(tx, 'intake.report.use')).find((u) => u.id === actor.userId)
          ?.county ?? null;
      const [row] = await tx.db
        .insert(report)
        .values({
          agencyId: actor.agencyId,
          reportNumber: await this.numbering.next(tx, 'report'),
          status: definition.initial,
          workflowKey,
          workflowVersion: version,
          receivedAt,
          channel: input.channel,
          purpose,
          county,
          screenerId: actor.userId,
          orgUnitId: await this.users.homeUnit(tx, actor.userId), // increment 133: the screener's team
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await this.startTimer(
        tx,
        row,
        'intake-submission',
        'Submit intake for screening',
        receivedAt,
        actor.userId,
      );
      await tx.audit({
        action: 'report.created',
        entityType: RECORD_TYPE,
        entityId: row.id,
        after: { reportNumber: row.reportNumber, channel: row.channel, purpose },
      });
      return row;
    });
  }

  update(actor: ActorContext, id: string, expectedVersion: number, patch: DraftPatch): Promise<ReportRow> {
    return this.uow.run(actor, async (tx) => {
      const row = await this.editable(tx, id, expectedVersion);
      await assertCodes(tx, this.codes, [
        { field: 'channel', table: 'report-channel', value: patch.channel },
        { field: 'immediateCriteria', table: 'immediate-criterion', value: patch.immediateCriteria },
        { field: 'reporterRole', table: 'reporter-role', value: patch.reporterRole ?? undefined },
      ]);
      await assertPatchFields(tx, this.defs, this.units, row, patch);
      const {
        receivedAt,
        narrative,
        narrativeHtml,
        historyClearanceInfo,
        workerStatus,
        intakeRecommendations,
        ...rest
      } = patch;
      // CPS-021 (client defects 2026-11): Save on the Decision tab keeps the Status and the
      // recommendations, checked against the purpose's lists exactly as on submit.
      let choices: Partial<ReportRow> = {};
      if (workerStatus !== undefined || intakeRecommendations !== undefined) {
        const config = await reportWorkflowFor(tx, this.defs, row.purpose);
        const result = config.screeningTable ? await this.screening(tx, row) : null;
        const rows = await reportDecisionRows(tx, this.defs, this.responses, row, result?.pathway ?? null);
        choices = await decisionChoices(
          tx,
          this.codes,
          rows,
          { workerStatus, intakeRecommendations },
          await purposeFields(tx, this.defs, row.purpose),
        );
      }
      // Increment 87: the structured reporter's name is also the display name lists show.
      const d = patch.reporterDetails;
      const named = d ? [d['givenName'], d['middleName'], d['familyName']].filter(Boolean).join(' ') : '';
      const updated = await saveReport(tx, row, {
        ...rest,
        ...narrativeChanges(row, { narrative, narrativeHtml, historyClearanceInfo }, tx.now),
        ...choices,
        ...(named ? { reporterName: named } : {}),
        ...(receivedAt ? { receivedAt: new Date(receivedAt) } : {}),
      });
      // Increment 119: back-dating the receipt moves the submit clock (late reason asked when required).
      if (receivedAt && row.status === 'draft') {
        const r = await this.defs.decide(tx, 'cps-ir.timer-durations', { timer: 'intake-submission' });
        await this.timers.reschedule(
          tx,
          id,
          'intake-submission',
          addHours(new Date(receivedAt), Number(r.outputs[0]?.['hours'] ?? 0)),
          `${r.tableKey}@v${r.tableVersion}`,
        );
      }
      await tx.audit({
        action: 'report.updated',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { fields: Object.keys(patch) },
      });
      return updated;
    });
  }

  removeParticipant(actor: ActorContext, id: string, participantId: string) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.editable(tx, id);
      const inUse = (await allegationsOf(tx, id)).some(
        (a) => a.victimParticipantId === participantId || a.maltreatorParticipantId === participantId,
      );
      if (inUse) throw new ValidationError('Remove the allegations that name this person first.');
      await tx.db
        .update(reportParticipant)
        .set({ deletedAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(reportParticipant.id, participantId), eq(reportParticipant.reportId, id)));
      await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.participant-removed',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { participantId },
      });
    });
  }

  // CPS-038: where an allegation happened.
  addAllegation(
    actor: ActorContext,
    id: string,
    input: {
      victimParticipantId: string;
      maltreatorParticipantId: string;
      type: string;
    } & Partial<Record<'subtype' | 'incidentDate' | 'injuryDetails' | IncidentPlace, string | undefined>>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.editable(tx, id);
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'maltreatment-type', value: input.type }]);
      const participants = await participantsOf(tx, id);
      const victim = participants.find((p) => p.id === input.victimParticipantId);
      const maltreator = participants.find((p) => p.id === input.maltreatorParticipantId);
      if (!victim?.roles.includes('alleged-victim'))
        throw new ValidationError('Choose an alleged victim from the people on this report.');
      if (!maltreator?.roles.includes('alleged-maltreator'))
        throw new ValidationError('Choose an alleged maltreator from the people on this report.');
      // Increment 86: a sub-type is one of the SDM items the type opens.
      if (
        input.subtype &&
        !(await this.sdm.subtypes(tx, row))[input.type]?.some((o) => o.key === input.subtype)
      ) {
        const message = 'Choose a sub-type listed for this maltreatment type.';
        throw new ValidationError(message, [{ field: 'subtype', code: 'INVALID', message }]);
      }
      await tx.db.insert(allegation).values({
        agencyId: actor.agencyId,
        reportId: id,
        victimParticipantId: input.victimParticipantId,
        maltreatorParticipantId: input.maltreatorParticipantId,
        type: input.type,
        subtype: input.subtype ?? null,
        incidentDate: input.incidentDate ?? null,
        injuryDetails: input.injuryDetails ?? null,
        incidentLocation: input.incidentLocation?.trim() || null,
        incidentAddress: input.incidentAddress?.trim() || null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.allegation-added',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { type: input.type, subtype: input.subtype ?? null },
      });
    });
  }

  removeAllegation(actor: ActorContext, id: string, allegationId: string) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.editable(tx, id);
      await tx.db
        .update(allegation)
        .set({ deletedAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(allegation.id, allegationId), eq(allegation.reportId, id)));
      await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.allegation-removed',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { allegationId },
      });
    });
  }

  /** Live screening result while the worker types (prototype "Screening, live"): the recommendation with the configured name of its pathway (e.g. "family assessment"). */
  preview(actor: ActorContext, id: string): Promise<ScreeningResult & { pathwayLabel: string }> {
    return this.uow.run(actor, async (tx) => {
      const result = await this.screening(tx, await loadReport(tx, id));
      return { ...result, pathwayLabel: await this.pathwayLabel(tx, result.pathway) };
    });
  }

  submit(
    actor: ActorContext,
    id: string,
    expectedVersion: number,
    delayReason: string | undefined,
    capabilities: readonly string[],
    supervisorId?: string,
    recommendation?: { code: string; note?: string | undefined } | undefined,
    decision: Parameters<typeof decisionChoices>[3] = {},
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.editable(tx, id, expectedVersion);
      await assertSubmitChoices(tx, this.codes, this.users, actor.userId, supervisorId, recommendation);
      await assertDetailSettings(tx, this.defs, this.codes, this.responses, row); // increment 183 (ROA-20)
      const checks = await submitChecks(tx, this.defs, row, delayReason);
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const engineActor: Actor = { userId: actor.userId, roles: capabilities };
      const plan = planTransition(
        definition,
        row.status,
        'submit',
        engineActor,
        (g) => checks.find((c) => c.key === g)?.met ?? false,
      );
      // Screening applies to purposes that name a screening table (CPS, ROA); others have none.
      const config = await reportWorkflowFor(tx, this.defs, row.purpose);
      const result = config.screeningTable ? await this.screening(tx, row) : null;
      // Increment 148 (CJAMS Decision tab): the worker's status and a recommendation per sub-type.
      const rows = await reportDecisionRows(tx, this.defs, this.responses, row, result?.pathway ?? null);
      const choices = await decisionChoices(
        tx,
        this.codes,
        rows,
        decision,
        await purposeFields(tx, this.defs, row.purpose),
      );
      const updated = await saveReport(tx, row, {
        ...choices,
        status: plan.to,
        submittedAt: tx.now,
        submittedDelayReason: delayReason?.trim() || row.submittedDelayReason,
        ...recommendationFields(recommendation), // increment 126: kept when not given again
        ...(result
          ? {
              recommendedPathway: result.pathway,
              recommendedResponseHours: result.responseHours,
              screeningRuleRef: result.ruleRef,
              recommendedDecision: result.recommendation,
            }
          : {}),
      });
      await this.timers.satisfy(tx, id, 'intake-submission');
      await this.approvals.submit(tx, {
        subjectType: RECORD_TYPE,
        subjectId: id,
        recordType: RECORD_TYPE,
        recordId: id,
        kind: 'intake.screening',
        title: `Screening decision · ${row.reportNumber}`,
        summary: result
          ? `Recommended: ${result.recommendation === 'screen-out' ? 'screen out, ' : ''}${(await this.pathwayLabel(tx, result.pathway)).toLowerCase()}, ${result.responseHours === 0 ? 'immediate' : `${result.responseHours} h`} response`
          : `${config.label}: approve or close`,
        dueAt: addHours(tx.now, await this.hours(tx, 'screening-approval')),
        assignedTo: supervisorId ?? null,
        // Video 1 f0070 (CJAMS Submission History): the worker's Status and intake recommendation.
        details: submissionDetails(updated),
      });
      await tx.audit({
        action: 'report.submitted',
        entityType: RECORD_TYPE,
        entityId: id,
        before: { status: row.status },
        after: { status: plan.to, screening: result },
      });
      await tx.publish({
        name: INTAKE_EVENTS.reportSubmitted,
        aggregateId: id,
        payload: { status: plan.to },
      });
      return updated;
    });
  }

  async hours(tx: Tx, timerKey: string): Promise<number> {
    const r = await this.defs.decide(tx, 'cps-ir.timer-durations', { timer: timerKey });
    return Number(r.outputs[0]?.['hours'] ?? 0);
  }

  async startTimer(
    tx: Tx,
    row: ReportRow,
    key: string,
    label: string,
    from: Date,
    owner?: string,
  ): Promise<void> {
    const r = await this.defs.decide(tx, 'cps-ir.timer-durations', { timer: key });
    await this.timers.start(tx, {
      recordType: RECORD_TYPE,
      recordId: row.id,
      key,
      label: `${label} · ${row.reportNumber}`,
      dueAt: addHours(from, Number(r.outputs[0]?.['hours'] ?? 0)),
      ...(owner ? { ownerUserId: owner } : {}),
      ruleRef: `${r.tableKey}@v${r.tableVersion}`,
    });
  }

  /** The configured case label for a pathway (`cps.case-workflow`), e.g. "Family assessment". */
  async pathwayLabel(tx: Tx, pathway: string): Promise<string> {
    const out = (await this.defs.decide(tx, 'cps.case-workflow', { pathway })).outputs[0];
    return String(out?.['caseLabel'] ?? pathway);
  }

  async screening(tx: Tx, row: ReportRow): Promise<ScreeningResult> {
    const participants = await participantsOf(tx, row.id);
    const allegations = await allegationsOf(tx, row.id);
    const victimParticipantIds = new Set(allegations.map((a) => a.victimParticipantId));
    return screen(
      tx,
      this.defs,
      this.persons,
      {
        immediateCriteria: row.immediateCriteria,
        childFatality: row.childFatality,
        allegationTypes: allegations.map((a) => a.type),
        victimPersonIds: participants
          .filter((p) => victimParticipantIds.has(p.id) || p.roles.includes('alleged-victim'))
          .map((p) => p.personId),
        sdmAnswers: await this.sdm.answers(tx, row),
      },
      await this.calendar.timeZone(tx),
      (await reportWorkflowFor(tx, this.defs, row.purpose)).screeningTable,
    );
  }

  private async editable(tx: Tx, id: string, expectedVersion?: number): Promise<ReportRow> {
    const row = await loadReport(tx, id);
    // Increment 125: the reviewing supervisor may change a report waiting for approval.
    await assertReportEditable(tx, row, this.approvals, this.users);
    if (expectedVersion !== undefined && row.version !== expectedVersion) {
      throw new ConcurrencyConflictError('Someone else changed this report. Reload it and try again.');
    }
    return row;
  }
}

type IncidentPlace = 'incidentLocation' | 'incidentAddress';
