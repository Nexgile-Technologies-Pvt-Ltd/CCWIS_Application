import { RECORD_VIEWS, type RecordViews } from '../../audit/audit.api.js';
import { unitsInScope } from '../../../common/access-scope.js';
import { assertCanSeeReport, canSeeReport } from './report-restricted.js';
import { report, reportParticipant } from '@ccwis/db';
import { availableActions } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { historyOf } from '../../../infrastructure/history.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { decisionHistory } from '../../../common/decision-history.js';
import { allegationsOf, loadReport, participantsOf, type ReportRow } from './report.store.js';
import type { ScreeningResult } from './screening.js';
import { purposeFields, reportWorkflowFor, submitChecks, routedWorkflowFor } from './report-config.js';
import { jurisdictions, reportDecisionRows } from './report-fields.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { ORG_UNITS, type OrgUnitReader } from '../../platform/platform.api.js';
import { ReportSdmService } from './report-sdm.js';
import { reportExtrasOf } from './report-extras.js';
import { decisionOptions, detailsContext, unsetDetailSettings } from './report-roa.js';
import { reportRelationships } from './report-relationships.js';
import { commentsOf } from './report-comments.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { ReportService } from './report.service.js';

export type ReportScope = 'mine' | 'pending' | 'recent';

/** Read models for the intake screens: list rows and the full report view. */
@Injectable()
export class ReportViews {
  constructor(
    private readonly sdm: ReportSdmService,
    private readonly uow: UnitOfWork,
    private readonly reports: ReportService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(RECORD_VIEWS) private readonly recordViews: RecordViews,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
  ) {}

  list(actor: ActorContext, scope: ReportScope, caps: readonly string[] = []) {
    return this.uow.run(actor, async (tx) => {
      const where =
        scope === 'mine'
          ? and(eq(report.screenerId, actor.userId), isNull(report.deletedAt))
          : scope === 'pending'
            ? and(eq(report.status, 'pending-approval'), isNull(report.deletedAt))
            : isNull(report.deletedAt);
      // Increment 134 (F2): restricted reports only for those who may see them; other lists in the
      // scope of the user's intake.report.read.
      const units = unitsInScope(actor.access, 'intake.report.read');
      const inUnits =
        scope === 'mine' || units === 'all'
          ? undefined
          : or(
              eq(report.screenerId, actor.userId),
              units.length ? inArray(report.orgUnitId, units) : sql`false`,
            );
      const rows = (
        await tx.db
          .select()
          .from(report)
          .where(and(where, inUnits))
          .orderBy(desc(report.receivedAt))
          .limit(100)
      ).filter((r) => canSeeReport(r, actor, caps));
      // Increment 157 (CJAMS Intake Referrals supervisor filter): the supervisor each pending report went to.
      const sentTo = new Map<string, string | null>();
      for (const r of rows.filter((x) => x.status === 'pending-approval'))
        sentTo.set(r.id, (await this.approvals.pendingFor(tx, r.id))?.assignedTo ?? null);
      const names = await this.users.names(tx, [
        ...rows.map((r) => r.screenerId),
        ...[...sentTo.values()].filter((x) => x !== null),
      ]);
      const extra = await this.listExtras(tx, rows);
      return rows.map((r) => ({
        id: r.id,
        version: r.version,
        reportNumber: r.reportNumber,
        status: r.status,
        receivedAt: r.receivedAt.toISOString(),
        channel: r.channel,
        decision: r.decision,
        recommendedResponseHours: r.recommendedResponseHours,
        screener: names[r.screenerId] ?? '',
        investigationId: r.investigationId,
        serviceCaseId: r.serviceCaseId,
        // Increment 87 (CJAMS My Intakes / Intake Referrals columns).
        purpose: r.purpose,
        updatedAt: r.updatedAt.toISOString(),
        /** Increment 119 (CJAMS Intake Referrals "Submitted date & time"). */
        submittedAt: r.submittedAt?.toISOString() ?? null,
        restricted: r.restricted,
        headOfHousehold: extra.hoh.get(r.id) ?? null,
        priorReports: extra.prior.get(r.id) ?? 0,
        decisionDueAt:
          r.status === 'pending-approval' && r.submittedAt && extra.screened.has(r.purpose)
            ? new Date(r.submittedAt.getTime() + extra.approvalHours * 3_600_000).toISOString()
            : null,
        // Increment 157 (CJAMS supervisor INTAKE SUMMARY column and Intake Referrals supervisor filter).
        summary: (r.narrative ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
        sentToId: sentTo.get(r.id) ?? null,
        sentTo: names[sentTo.get(r.id) ?? ''] ?? null,
      }));
    });
  }

  /**
   * Increment 87: list extras in a few queries — each report's head of household, how many earlier
   * reports involve the same people (CJAMS "PRIOR"), and which purposes run the screening clock.
   */
  private async listExtras(tx: Tx, rows: readonly ReportRow[]) {
    const ids = rows.map((r) => r.id);
    const hoh = new Map<string, string>();
    const prior = new Map<string, number>();
    if (!ids.length) return { hoh, prior, screened: new Set<string>(), approvalHours: 0 };
    const parts = await tx.db
      .select({
        reportId: reportParticipant.reportId,
        personId: reportParticipant.personId,
        hoh: reportParticipant.headOfHousehold,
      })
      .from(reportParticipant)
      .where(and(inArray(reportParticipant.reportId, ids), isNull(reportParticipant.deletedAt)));
    const heads = parts.filter((p) => p.hoh);
    const people = await this.persons.summaries(tx, [...new Set(heads.map((p) => p.personId))]);
    for (const h of heads) {
      const p = people.find((x) => x.id === h.personId);
      if (p) hoh.set(h.reportId, [p.givenName, p.familyName].filter(Boolean).join(' '));
    }
    const personIds = [...new Set(parts.map((p) => p.personId))];
    const others = personIds.length
      ? await tx.db
          .select({
            reportId: report.id,
            personId: reportParticipant.personId,
            receivedAt: report.receivedAt,
          })
          .from(reportParticipant)
          .innerJoin(report, eq(report.id, reportParticipant.reportId))
          .where(
            and(
              inArray(reportParticipant.personId, personIds),
              isNull(reportParticipant.deletedAt),
              isNull(report.deletedAt),
            ),
          )
      : [];
    for (const r of rows) {
      const mine = new Set(parts.filter((p) => p.reportId === r.id).map((p) => p.personId));
      const earlier = new Set(
        others
          .filter((o) => o.reportId !== r.id && mine.has(o.personId) && o.receivedAt < r.receivedAt)
          .map((o) => o.reportId),
      );
      prior.set(r.id, earlier.size);
    }
    const screened = new Set<string>();
    for (const purpose of new Set(rows.map((r) => r.purpose)))
      if ((await reportWorkflowFor(tx, this.defs, purpose)).screeningTable) screened.add(purpose);
    const approvalHours = Number(
      (await this.defs.decide(tx, 'cps-ir.timer-durations', { timer: 'screening-approval' })).outputs[0]?.[
        'hours'
      ] ?? 0,
    );
    return { hoh, prior, screened, approvalHours };
  }

  view(actor: ActorContext, id: string, capabilities: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertCanSeeReport(row, actor, capabilities);
      await this.recordViews.viewed(tx, 'intake.report', id); // increment 136
      const participants = await participantsOf(tx, id);
      const people = await this.persons.summaries(
        tx,
        participants.map((p) => p.personId),
      );
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const editable = row.status === 'draft' || row.status === 'returned';
      const history = await historyOf(tx, [id]);
      const names = await this.users.names(tx, [
        row.screenerId,
        row.decidedBy ?? '',
        ...history.map((h) => h.actorId),
      ]);
      const actions = availableActions(definition, row.status, {
        userId: actor.userId,
        roles: capabilities,
      }).filter(
        (a) =>
          !['screen-in', 'screen-out'].includes(a) ||
          (capabilities.includes('intake.report.decide') && row.screenerId !== actor.userId),
      );
      const config = await reportWorkflowFor(tx, this.defs, row.purpose);
      const details = row.detailsResponseId ? await this.responses.get(tx, row.detailsResponseId) : null;
      // Increment 119: what screen-in will do for this report (ROA-CPS routes by jurisdiction).
      const routed = await routedWorkflowFor(tx, this.defs, row.purpose, details?.answers ?? null);
      const screening =
        editable && config.screeningTable
          ? await this.withLabel(tx, await this.reports.screening(tx, row))
          : null;
      return {
        ...row,
        // Increment 148 (CJAMS intake Narrative and Decision tabs, video fidelity).
        ...(await this.fieldsView(tx, row, editable, screening?.pathway ?? null)),
        receivedAt: row.receivedAt.toISOString(),
        /** Increment 125 (CJAMS intake submission history): each submission and its decision. */
        decisions: await decisionHistory(tx, this.approvals, this.users, [row.id]),
        statusLabel: definition.states.find((s) => s.key === row.status)?.label ?? row.status,
        /** What the purpose configures: its label, whether screen-in opens a case, its details form. */
        intake: {
          purposeLabel: config.label,
          opensCase: routed.opensCase,
          screens: Boolean(config.screeningTable),
          caseKind: routed.caseKind,
          /** Increment 173: the details tab's name (CJAMS "ROA CPS") and the supervisor's choices. */
          detailsLabel: config.detailsLabel,
          ...(await decisionOptions(tx, this.defs, this.codes, row, definition)),
        },
        /** Increment 173: what the details form's read-only fields show (ROA State in state). */
        detailsContext: await detailsContext(tx, this.defs, this.codes, true),
        /** Increment 85: the SDM screening tool (form, answers, groups the allegations open). */
        sdm: await this.sdm.view(tx, row, config.screeningForm),
        // Increment 98 (CJAMS): quick persons and intake contacts.
        ...(await reportExtrasOf(tx, row.id)),
        /** Increment 114 (CJAMS Relationship tab): relationships among the people, labelled both ways. */
        relationships: await reportRelationships(tx, this.defs, this.persons, people),
        details: config.detailsForm
          ? { formKey: config.detailsForm, answers: details?.answers ?? null }
          : null,
        /** The submit checklist from the workflow's guards (the page shows exactly what submit enforces). */
        submitChecks: editable
          ? await submitChecks(
              tx,
              this.defs,
              row,
              undefined,
              await unsetDetailSettings(tx, this.defs, this.codes, this.responses, row),
            )
          : [],
        screener: names[row.screenerId] ?? '',
        decidedByName: row.decidedBy ? (names[row.decidedBy] ?? '') : null,
        /** Increment 84: after this the supervisor gives a delay reason (cps-ir.timer-durations screening-approval). */
        decisionLateAt: row.submittedAt
          ? new Date(
              row.submittedAt.getTime() +
                Number(
                  (await this.defs.decide(tx, 'cps-ir.timer-durations', { timer: 'screening-approval' }))
                    .outputs[0]?.['hours'] ?? 0,
                ) *
                  3_600_000,
            ).toISOString()
          : null,
        participants: participants.map((p) => ({
          ...p,
          person: people.find((x) => x.id === p.personId) ?? null,
        })),
        allegations: await allegationsOf(tx, id),
        screening,
        availableActions: actions,
        timers: (await this.timers.open(tx, id)).map((t) => ({ ...t, dueAt: t.dueAt.toISOString() })),
        history: history.map((h) => ({ ...h, actorName: names[h.actorId] ?? 'System' })),
        /** Increment 126 (CJAMS intake comments), newest first. */
        comments: await commentsOf(tx, this.users, row.id),
        /** Increment 126 (CJAMS SDM AUDIT): each save of the screening tool, newest first. */
        sdmHistory: history
          .filter((h) => h.action === 'report.sdm-saved')
          .reverse()
          .map((h) => ({
            at: h.at,
            actorName: names[h.actorId] ?? 'System',
            workerRequest: (h.detail?.['workerRequest'] as string | null | undefined) ?? null,
          })),
        links: {
          self: `/api/v1/intake/reports/${id}`,
          ...(row.investigationId
            ? { investigation: `/app/investigation/cases/${row.investigationId}` }
            : {}),
          ...(row.serviceCaseId ? { serviceCase: `/app/casework/cases/${row.serviceCaseId}` } : {}),
        },
      };
    });
  }

  /** Reports by id for other modules' read models (e.g. report numbers on a case). */
  numbers(actor: ActorContext, ids: readonly string[]) {
    return this.uow.run(actor, async (tx) =>
      ids.length
        ? tx.db
            .select({ id: report.id, reportNumber: report.reportNumber })
            .from(report)
            .where(inArray(report.id, [...ids]))
        : [],
    );
  }

  /**
   * Increment 148: the communication's label (retired values too), what the purpose shows and
   * requires, the jurisdictions a draft can choose, and the Decision grid's rows.
   */
  private async fieldsView(tx: Tx, row: ReportRow, editable: boolean, pathway: string | null) {
    return {
      channelLabel: (await this.codes.labelOf(tx, 'report-channel', row.channel)) ?? row.channel,
      purposeFields: await purposeFields(tx, this.defs, row.purpose),
      jurisdictions: editable ? await jurisdictions(tx, this.units) : [],
      decisionRows: await reportDecisionRows(tx, this.defs, this.responses, row, pathway),
    };
  }

  private async withLabel(
    tx: Tx,
    result: ScreeningResult,
  ): Promise<ScreeningResult & { pathwayLabel: string }> {
    return { ...result, pathwayLabel: await this.reports.pathwayLabel(tx, result.pathway) };
  }
}
