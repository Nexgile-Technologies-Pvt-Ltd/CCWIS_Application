import { RECORD_VIEWS, type RecordViews } from '../../audit/audit.api.js';
import { oversightUnits } from '../../../common/access-scope.js';
import { assignmentHistory } from '../../../common/assignment-history.js';
import { CASE_ASSIGNMENTS, type CaseAssignments } from '../../workflow/workflow.api.js';
import { serviceCase } from '@ccwis/db';
import { caseRecordsOf } from '../../../common/case-records.js';
import { availableActions } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { historyOf } from '../../../infrastructure/history.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { labelledRelationships, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { activeSenMembers } from './case-sen.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { decisionHistory } from '../../../common/decision-history.js';
import { CASEWORK_OVERSIGHT, caseConfig, members, plans, SEALED_READ } from './casework.store.js';
import { readableCase } from './case-read-gate.js';
import { agreementsOf } from './service-agreement.js';
import { closureViewOf } from './closure-view.js';
import { serviceLogsOf } from './case-closure-extras.js';
import { visitationPlansOf } from './plan-signatures.js';
import { childrenNeedingVisitationPlan } from './visitation-plan.js';
import { seriesKey, versionsOfSeries } from './service-plans-facts.js';
import { ServicePlansView } from './service-plans.view.js';
import { CaseAssessmentsService } from './case-assessments.js';
import { CaseCounty } from './case-county.js';
import { caseListColumns, caseTypeLabels, withoutRestricted } from './case-list-columns.js';
import { CaseIndicators } from './case-indicators.js';
import { RemovalViews } from './removal-views.js';
import { InvestigationLink } from './investigation-link.js';
import { ServiceCaseService } from './service-case.service.js';
import { CaseProgramLabels } from './case-program-label.js';

export type CaseScope = 'mine' | 'to-be-assigned' | 'team';

/** Read models for the service case list and record page. */
@Injectable()
export class CaseworkViews {
  constructor(
    @Inject(RECORD_VIEWS) private readonly recordViews: RecordViews,
    private readonly uow: UnitOfWork,
    private readonly cases: ServiceCaseService,
    private readonly assessments: CaseAssessmentsService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(CASE_ASSIGNMENTS) private readonly caseAssignments: CaseAssignments,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    private readonly counties: CaseCounty,
    private readonly investigations: InvestigationLink,
    private readonly indicators: CaseIndicators,
    private readonly removalViews: RemovalViews,
    // Increment 236 (B12): the plans grid, the plan block and the versions grid.
    private readonly planViews: ServicePlansView,
    // Increment 276: the program label from the open program areas (`casework.case-program-label`).
    private readonly programLabels: CaseProgramLabels,
  ) {}

  list(actor: ActorContext, scope: CaseScope, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      // Increment 134 (F2): oversight lists are limited to the units in the user's scope.
      const units = oversightUnits(actor, caps, CASEWORK_OVERSIGHT);
      // The cases oversight adds to the user's own: none (no oversight), all, or those in the units.
      const oversight =
        units === 'all' ? sql`true` : units?.length ? inArray(serviceCase.orgUnitId, units) : sql`false`;
      const supervising = eq(serviceCase.supervisorId, actor.userId);
      const mine = or(eq(serviceCase.familyWorkerId, actor.userId), supervising);
      const filter =
        scope === 'to-be-assigned'
          ? and(eq(serviceCase.status, 'to-be-assigned'), or(supervising, oversight))
          : scope === 'team'
            ? or(mine, oversight)
            : mine;
      const rows = await tx.db
        .select()
        .from(serviceCase)
        .where(and(isNull(serviceCase.deletedAt), isNull(serviceCase.sealedAt), filter))
        .orderBy(desc(serviceCase.openedAt))
        .limit(200)
        .then(async (all) => {
          // Increment 134 (F2-b): cases from restricted reports only for the people on them.
          const restricted = await this.intake.restricted(
            tx,
            all.map((r) => r.reportId ?? ''),
          );
          return withoutRestricted(all, restricted, actor.userId, caps);
        });
      const names = await this.users.names(
        tx,
        rows.flatMap((r) => [r.familyWorkerId ?? '', r.supervisorId]),
      );
      // Increment 181 (1.184): people, placements and service logs read once for the whole list.
      const sources = { intake: this.intake, persons: this.persons, counties: this.counties };
      const { columns, batch } = await caseListColumns(tx, sources, rows, actor.userId);
      const icwaShown = await this.indicators.icwaBadgeShown(tx);
      const typeLabels = await caseTypeLabels(tx, this.defs, rows); // increment 246
      const programs = await this.programLabels.of(tx, rows); // increment 276
      return Promise.all(
        rows.map(async (r) => {
          const childIds = batch.children.get(r.id) ?? [];
          const people = childIds.map((id) => batch.people.get(id)).filter((p) => p !== undefined);
          const due = (await this.timers.open(tx, r.id))[0];
          return {
            id: r.id,
            caseNumber: r.caseNumber,
            status: r.status,
            programArea: r.programArea,
            worker: r.familyWorkerId ? (names[r.familyWorkerId] ?? '') : '',
            supervisor: names[r.supervisorId] ?? '',
            openedAt: r.openedAt.toISOString(),
            focus: people.map((p) => `${p.givenName} ${p.familyName.slice(0, 1)}.`).join(', '),
            nextDue: due ? { label: due.label, dueAt: due.dueAt.toISOString() } : null,
            icwa: await this.indicators.icwaBadge(tx, childIds, icwaShown),
            ...columns.get(r.id), // Increment 157 (CJAMS dashboard grid columns).
            // Increment 246: the assign inbox's TYPE column and its ASSIGN ADOPTION CASE tab.
            caseType: r.caseType,
            caseLabel: typeLabels.get(r.caseType) ?? r.caseType,
            ...programs.get(r.id), // Increment 276: programAreas and programCode.
          };
        }),
      );
    });
  }

  /**
   * The case page. `recordView: false` is for the mobile briefcase, which downloads the case without
   * anyone viewing it: the device sends record.viewed when the worker opens it (technical
   * documentation C11), and the mobile module audits the download itself.
   */
  view(actor: ActorContext, id: string, caps: readonly string[], options: { recordView?: boolean } = {}) {
    return this.uow.run(actor, async (tx) => {
      const gate = { investigations: this.investigations, intake: this.intake };
      const row = await readableCase(tx, gate, actor, id, caps);
      if (options.recordView !== false) await this.recordViews.viewed(tx, 'casework.service-case', id); // increment 136
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const config = await caseConfig(tx, this.defs, row.caseType);
      const people = await members(tx, id, caps.includes(SEALED_READ));
      const summaries = await this.persons.summaries(
        tx,
        people.map((p) => p.personId),
      );
      const versions = await plans(tx, id);
      const current = versions[0] ?? null;
      const history = await historyOf(tx, row.reportId ? [id, row.reportId] : [id]);
      const names = await this.users.names(tx, [
        row.familyWorkerId ?? '',
        row.supervisorId,
        ...versions.flatMap((v) => [v.submittedBy ?? '', v.decidedBy ?? '']),
        ...history.map((h) => h.actorId),
      ]);
      const answers = async (responseId: string | null) =>
        responseId ? (await this.responses.get(tx, responseId)).answers : null;
      const missing = await this.indicators.missingIdentifiers(tx, id);
      return {
        id: row.id,
        version: row.version,
        caseNumber: row.caseNumber,
        caseLabel: config.caseLabel,
        sealed: row.sealedAt !== null,
        status: row.status,
        statusLabel: definition.states.find((s) => s.key === row.status)?.label ?? row.status,
        openDecision: config.openDecision, // Increment 190 (KIN-41): kinship "Accepted"
        stages: definition.states.map((s) => ({ key: s.key, label: s.label, terminal: Boolean(s.terminal) })),
        programArea: row.programArea,
        subProgramArea: row.subProgramArea,
        ...(await this.programLabels.of(tx, [row])).get(row.id), // Increment 276 (GAP3-19)
        openedAt: row.openedAt.toISOString(),
        serviceStartOn: row.serviceStartOn,
        plannedEndOn: row.plannedEndOn, // Increment 284: the adoption case's end (18th birthday)
        closedAt: row.closedAt?.toISOString() ?? null,
        county: await this.counties.of(tx, row),
        countySource: await this.counties.source(tx),
        reopenCount: row.reopenCount,
        reportId: row.reportId,
        worker: row.familyWorkerId ? { id: row.familyWorkerId, name: names[row.familyWorkerId] ?? '' } : null,
        supervisor: { id: row.supervisorId, name: names[row.supervisorId] ?? '' },
        members: people.map((p) => ({
          personId: p.personId,
          roles: p.roles,
          personRole: p.personRole,
          person: summaries.find((s) => s.id === p.personId) ?? null,
          missingIdentifiers: missing[p.personId] ?? [],
          confirmedAt: p.confirmedAt?.toISOString() ?? null,
        })),
        /** Increment 93 (CJAMS service agreement, service log and closure decision). */
        // Increment 156 (CJAMS agreements grid): every agreement, newest first; `agreement` is the latest.
        ...(await agreementsOf(tx, row.id, this.users)),
        serviceLogs: await serviceLogsOf(tx, row.id),
        visitationPlans: await visitationPlansOf(tx, row.id),
        /** Increment 237 (OOH-39): children in out-of-home care with no visitation plan. */
        visitationPlanNeeded: await childrenNeedingVisitationPlan(tx, this.defs, row.id),
        /** Increment 105 (CJAMS "Related cases"). */
        /** Increment 120 (CJAMS ASSIGNMENTS): who was assigned, from when to when. */
        assignments: await assignmentHistory(tx, this.caseAssignments, this.users, id),
        /** Increment 125 (CJAMS Decision history): the case's and its intake's approvals. */
        decisions: await decisionHistory(tx, this.approvals, this.users, [id, row.reportId]),
        /** Increment 125 (CJAMS Relationship tab): relationships among the people, labelled both ways. */
        relationships: await labelledRelationships(tx, this.defs, this.persons, summaries),
        relatedCases: await this.intake.relatedReports(
          tx,
          people.map((p) => p.personId),
          row.reportId,
        ),
        /** Increment 104 (CJAMS Contacts sub-tabs). */
        records: await caseRecordsOf(
          tx,
          { defs: this.defs, responses: this.responses },
          'casework.service-case',
          row.id,
        ),
        /** Increment 103 (CJAMS case SUMMARY tab). */
        intakeSummary: row.reportId
          ? {
              ...(await this.intake.summary(tx, row.reportId)),
              dangerToWorker:
                (
                  await this.persons.dangerToWorker(
                    tx,
                    people.map((p) => p.personId),
                  )
                ).length > 0,
            }
          : null,
        assessments: await this.assessments.forCase(tx, row),
        closureDecision: row.closureDecision,
        tabs: config.tabs,
        senMembers: await activeSenMembers(tx, this.persons, summaries), // increment 173 (CJAMS SEN alert)
        icwa: await this.indicators.icwaBadge(
          tx,
          people.filter((p) => p.roles.includes('child')).map((p) => p.personId),
        ),
        // Increment 236 (B12): the latest plan's block (ServicePlansView, as the plan view endpoint),
        // its versions only, and the plans grid of every plan on the case.
        plan: current
          ? await this.planViews.block(tx, row, current, versions, names, actor, caps, summaries)
          : null,
        planVersions: current
          ? await this.planViews.versionsGrid(
              tx,
              row,
              versionsOfSeries(versions, seriesKey(current)),
              names,
              actor,
              caps,
            )
          : [],
        servicePlans: await this.planViews.plansGrid(tx, versions),
        forms: { candidacy: config.candidacyForm, closure: config.closureForm },
        safeCarePlan: config.safeCarePlan,
        closure: await answers(row.closureResponseId),
        removals: await this.removalViews.removalsOf(tx, id, summaries, names),
        // Increment 226 (OOH-D-9, 21, 25): the child cards and the placement rate categories.
        removalChildren: await this.removalViews.childrenOf(tx, id, people, summaries),
        placementRateCategories: await this.removalViews.rateCategories(tx),
        // Increment 242 (B4, OOH-20): the efforts answers that ask the reason for not making efforts.
        effortsAskingReason: await this.removalViews.effortsAskingReason(tx),
        // Increment 176: every living arrangement of the case, with or without a removal (FD 15 ¶207).
        livingArrangements: await this.removalViews.arrangementsOf(tx, id),
        // Increment 178 (Case Connect, FD 16): the connected CPS cases' contacts and assessments, read through.
        connectedReportIds: row.connectedReportIds,
        cpsRecords: await this.investigations.cpsRecords(
          tx,
          [row.reportId, ...row.connectedReportIds].filter((x): x is string => Boolean(x)),
        ),
        // Increment 189 (CC-10, FD 16 ¶12, ¶14): the SDM screening of the case's reports; the web
        // lists their intake-level documents under the report's own read rule.
        sdmScreenings:
          (await this.intake.sdmScreenings?.(
            tx,
            [row.reportId, ...row.connectedReportIds].filter((x): x is string => Boolean(x)),
          )) ?? [],
        // A check the case type does not use (the Plan of Safe Care outside SEN) is not shown.
        // closureChecks, closureApproval, closureRecordRequired (closure-view.ts, increment 156).
        ...(await closureViewOf(tx, { approvals: this.approvals, defs: this.defs, cases: this.cases }, row, {
          safeCarePlan: config.safeCarePlan,
          userId: actor.userId,
          caps,
        })),
        timers: (await this.timers.open(tx, id)).map((t) => ({
          ...t,
          dueAt: t.dueAt.toISOString(),
          overdue: t.dueAt < tx.now,
        })),
        availableActions: availableActions(definition, row.status, {
          userId: actor.userId,
          roles: caps,
        }).filter((a) => !['approve-closure', 'reject-closure', 'cancel'].includes(a)),
        isFamilyWorker: row.familyWorkerId === actor.userId,
        history: history.map((h) => ({ ...h, actorName: names[h.actorId] ?? 'System' })),
        links: { report: row.reportId ? `/app/intake/reports/${row.reportId}` : null },
      };
    });
  }
}
