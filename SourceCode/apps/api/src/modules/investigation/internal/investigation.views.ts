import { RECORD_VIEWS, type RecordViews } from '../../audit/audit.api.js';
import { ForbiddenError } from '@ccwis/contracts';
import { oversightUnits } from '../../../common/access-scope.js';
import { assignmentHistory } from '../../../common/assignment-history.js';
import { CASE_ASSIGNMENTS, type CaseAssignments } from '../../workflow/workflow.api.js';
import { appeal, investigation } from '@ccwis/db';
import { caseRecordsOf } from '../../../common/case-records.js';
import { contactNoteSettings } from '../../../common/contact-note.js';
import { contactNoteViews } from '../../../common/contact-note-view.js';
import { noticesOf } from './finding-notices.js';
import { overduePrompt } from './overdue-prompt.js';
import { availableActions } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { historyOf } from '../../../infrastructure/history.js';
import { assessmentHistory } from './assessment-history.js';
import { type ActorContext, UnitOfWork, type Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { INTAKE_READER, type IntakeReader, type ReportListFacts } from '../../intake/intake.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  labelledRelationships,
  PERSON_DIRECTORY,
  type PersonDirectory,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  caseFollowUps,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { decisionHistory } from '../../../common/decision-history.js';
import { caseWorkflowFor } from './case-timers.js';
import { CompletionService } from './completion.service.js';
import { ExpungementService } from './expungement.service.js';
import {
  assertCanSee,
  assessments,
  contacts,
  findings,
  loadInvestigation,
  participants,
  requests,
  INVESTIGATION_OVERSIGHT,
  canSeeRestricted,
  EXPUNGED_READ,
} from './investigation.store.js';
import { firstFaceToFaceAt } from './face-to-face.js';
import { allegationDetailsOf } from './allegation-detail.js';
import { appealView, hiddenAllegations, visibleRoles } from './allegation-appeal-view.js';
import { FindingFormsService } from './finding-forms.js';
import { cpsCatalogue } from './cps-assessment-catalogue.js';

export type CaseScope = 'mine' | 'team' | 'appeals' | 'appealable';

const HIDDEN_ACTIONS = new Set(['approve-completion', 'reject-completion', 'cancel']);

/** Read models: case lists and the case 360 (prototype redesign "Case 360"). */
@Injectable()
export class InvestigationViews {
  constructor(
    @Inject(RECORD_VIEWS) private readonly recordViews: RecordViews,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly findingForms: FindingFormsService,
    private readonly uow: UnitOfWork,
    private readonly completion: CompletionService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(CASE_ASSIGNMENTS) private readonly caseAssignments: CaseAssignments,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    private readonly expungement: ExpungementService,
    @Inject(SERVICE_CASES) private readonly serviceCases: ServiceCases,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
  ) {}

  list(actor: ActorContext, scope: CaseScope, caps: readonly string[], showExpunged = false) {
    return this.uow.run(actor, async (tx) => {
      // Increment 172: expunged records are listed only for holders of the expunged read who ask.
      const withExpunged = showExpunged && caps.includes(EXPUNGED_READ);
      const expunged = withExpunged ? undefined : ne(investigation.status, 'expunged');
      // Increment 134 (F2): "team" is the cases in the scope of the user's oversight permission.
      const teamUnits = oversightUnits(actor, caps, INVESTIGATION_OVERSIGHT);
      const mine = or(eq(investigation.workerId, actor.userId), eq(investigation.supervisorId, actor.userId));
      const filter =
        scope === 'appeals'
          ? eq(investigation.appealWorkerId, actor.userId)
          : scope === 'appealable'
            ? and(
                eq(investigation.status, 'completed'),
                inArray(investigation.disposition, ['indicated', 'unsubstantiated']),
              )
            : scope === 'team' && teamUnits === 'all'
              ? undefined
              : scope === 'team' && Array.isArray(teamUnits) && teamUnits.length
                ? or(mine, inArray(investigation.orgUnitId, teamUnits))
                : mine;
      // Increment 191 (APX-23, S3-EXP r13): the special user finds any expunged record of the agency
      // in "my", team and appeals lists (the basic search reads the team list), as the full-text search does.
      const scoped =
        withExpunged && (scope === 'mine' || scope === 'team' || scope === 'appeals') && filter
          ? or(filter, eq(investigation.status, 'expunged'))
          : filter;
      const rows = await tx.db
        .select()
        .from(investigation)
        .where(and(isNull(investigation.deletedAt), expunged, scoped))
        .orderBy(desc(investigation.startedAt))
        .limit(200)
        .then(async (all) => {
          const restricted = await this.intake.restricted(
            tx,
            all.map((r) => r.reportId),
          );
          return all.filter((r) => !restricted.has(r.reportId) || canSeeRestricted(r, actor, caps));
        });
      const names = await this.users.names(
        tx,
        rows.flatMap((r) => [r.workerId, r.supervisorId]),
      );
      const caseLabels = new Map<string, string>();
      for (const pathway of new Set(rows.map((r) => r.pathway)))
        caseLabels.set(pathway, (await caseWorkflowFor(tx, this.defs, pathway)).caseLabel);
      // Increment 157 (CJAMS My IR / My AR Cases columns): the intake's facts and head of household.
      const intakes = await this.intake.listFacts(
        tx,
        rows.map((r) => r.reportId),
      );
      const heads = await this.persons.summaries(tx, [
        ...new Set([...intakes.values()].map((f) => f.headOfHouseholdPersonId).filter((x) => x !== null)),
      ]);
      const headName = (id: string | null | undefined) => {
        const p = heads.find((h) => h.id === id);
        return p ? [p.givenName, p.familyName].filter(Boolean).join(' ') : null;
      };
      return Promise.all(
        rows.map(async (r) => {
          const people = await participants(tx, r.id);
          const victims = await this.persons.summaries(
            tx,
            people.filter((p) => p.roles.includes('alleged-victim')).map((p) => p.personId),
          );
          const due = (await this.timers.open(tx, r.id))[0];
          return {
            id: r.id,
            version: r.version,
            caseNumber: r.caseNumber,
            status: r.status,
            pathway: r.pathway,
            caseLabel: caseLabels.get(r.pathway) ?? r.pathway,
            disposition: r.disposition,
            worker: names[r.workerId] ?? '',
            supervisor: names[r.supervisorId] ?? '',
            startedAt: r.startedAt.toISOString(),
            focus: victims.map((v) => `${v.givenName} ${v.familyName.slice(0, 1)}.`).join(', '),
            nextDue: due ? { label: due.label, dueAt: due.dueAt.toISOString() } : null,
            ...this.intakeColumns(r, intakes.get(r.reportId), headName),
          };
        }),
      );
    });
  }

  /** Increment 157: CJAMS TYPE, HEAD OF HOUSEHOLD, INTAKE RECEIVED, ACCEPTED and JURISDICTION. */
  private intakeColumns(
    r: typeof investigation.$inferSelect,
    facts: ReportListFacts | undefined,
    headName: (id: string | null | undefined) => string | null,
  ) {
    return {
      purpose: facts?.purpose ?? null,
      reportNumber: facts?.reportNumber ?? null,
      headOfHousehold: headName(facts?.headOfHouseholdPersonId),
      intakeReceivedAt: facts?.receivedAt.toISOString() ?? null,
      acceptedAt: r.acceptedAt?.toISOString() ?? null,
      completedAt: r.completedAt?.toISOString() ?? null,
      jurisdiction: facts?.county ?? null,
    };
  }

  /**
   * The case page. `recordView: false` is for the mobile briefcase, which downloads the case without
   * anyone viewing it: the device sends record.viewed when the worker opens it (technical
   * documentation C11), and the mobile module audits the download itself.
   */
  view(actor: ActorContext, id: string, caps: readonly string[], options: { recordView?: boolean } = {}) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if ((await this.intake.restricted(tx, [row.reportId])).size && !canSeeRestricted(row, actor, caps))
        throw new ForbiddenError('This case is restricted.');
      if (options.recordView !== false) await this.recordViews.viewed(tx, 'investigation.case', id); // increment 136: record views
      const definition = await this.defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
      const people = await participants(tx, id);
      const summaries = await this.persons.summaries(
        tx,
        people.map((p) => p.personId),
      );
      const facts = await this.intake.facts(tx, row.reportId);
      const byParticipant = new Map(facts.participants.map((p) => [p.id, p.personId]));
      const details = await allegationDetailsOf(tx, id);
      const found = await findings(tx, id);
      // Increment 172: expunged allegations and the maltreator role they carried, per viewer.
      const hidden = await hiddenAllegations(tx, this.defs, facts, found, caps);
      const deps = { defs: this.defs, codes: this.codes, responses: this.responses };
      const appeals = await appealView(tx, deps, row, facts, hidden);
      const shown = { ...facts, allegations: facts.allegations.filter((a) => !hidden.has(a.id)) };
      const connectedServiceCase = await this.serviceCases.forReport(tx, row.reportId);
      const history = await historyOf(tx, [id, row.reportId]);
      const assessmentRows = await assessments(tx, id);
      const names = await this.users.names(tx, [
        // Increment 147: who sent, decided and was sent each assessment.
        ...assessmentRows.flatMap((a) => [a.createdBy, a.updatedBy, a.decidedBy ?? '', a.routedTo ?? '']),
        row.workerId,
        row.supervisorId,
        row.appealWorkerId ?? '',
        ...history.map((h) => h.actorId),
      ]);
      const [appealRow] = await tx.db.select().from(appeal).where(eq(appeal.investigationId, id));
      const actions = availableActions(definition, row.status, { userId: actor.userId, roles: caps }).filter(
        (a) =>
          !HIDDEN_ACTIONS.has(a) &&
          (a !== 'accept' || row.workerId === actor.userId) &&
          (!['decide-appeal', 'expunge'].includes(a) || row.appealWorkerId === actor.userId),
      );
      const guards = definition.transitions.flatMap((t) => t.guards ?? []);
      const config = await caseWorkflowFor(tx, this.defs, row.pathway);
      const summary = row.summaryResponseId ? await this.responses.get(tx, row.summaryResponseId) : null;
      const contactRows = await contacts(tx, id);
      return {
        id: row.id,
        version: row.version,
        caseNumber: row.caseNumber,
        caseLabel: config.caseLabel,
        /** Record sections the case workflow uses (configuration decides; the page follows). */
        sections: {
          findings: guards.includes('findings-recorded'),
          summary: Boolean(config.summaryForm),
          appeal: definition.transitions.some((t) => t.action === 'assign-appeal'),
        },
        /** The configured case summary (form and label) and its saved answers, if any. */
        summary: config.summaryForm
          ? {
              formKey: config.summaryForm,
              label: config.summaryLabel,
              answers: summary?.answers ?? null,
            }
          : null,
        status: row.status,
        statusLabel: definition.states.find((s) => s.key === row.status)?.label ?? row.status,
        /** The case workflow's states in order, for the stage path (configuration, not the page). */
        stages: definition.states.map((s) => ({ key: s.key, label: s.label, terminal: Boolean(s.terminal) })),
        pathway: row.pathway,
        disposition: row.disposition,
        startedAt: row.startedAt.toISOString(),
        acceptedAt: row.acceptedAt?.toISOString() ?? null,
        completedAt: row.completedAt?.toISOString() ?? null,
        expungementEligibleOn: row.expungementEligibleOn,
        expungementAction: row.expungementAction,
        /** Retention: not yet, due, or held by a later report about the same people. */
        retention: await this.expungement.retention(tx, row),
        worker: { id: row.workerId, name: names[row.workerId] ?? '' },
        supervisor: { id: row.supervisorId, name: names[row.supervisorId] ?? '' },
        appealWorker: row.appealWorkerId
          ? { id: row.appealWorkerId, name: names[row.appealWorkerId] ?? '' }
          : null,
        report: {
          id: facts.id,
          reportNumber: facts.reportNumber,
          receivedAt: facts.receivedAt.toISOString(),
          narrative: facts.narrative,
        },
        participants: people.map((p) => ({
          personId: p.personId,
          roles: visibleRoles(p.personId, p.roles, appeals.maltreators, hidden),
          personRole: p.personRole,
          confirmedAt: p.confirmedAt?.toISOString() ?? null,
          person: summaries.find((s) => s.id === p.personId) ?? null,
        })),
        // Increment 153: labelled both ways (the findings grid's "Relationship to Maltreator").
        relationships: await labelledRelationships(tx, this.defs, this.persons, summaries),
        allegations: shown.allegations.map((a) => ({
          ...a,
          victimPersonId: byParticipant.get(a.victimParticipantId) ?? null,
          maltreatorPersonId: appeals.maltreators.get(a.id) ?? null,
          finding: found.find((f) => f.allegationId === a.id) ?? null,
          detail: details[a.id] ?? null,
        })),
        contacts: contactRows.map((c) => ({
          ...c,
          occurredAt: c.occurredAt.toISOString(),
          editable: c.editableUntil > tx.now && c.createdBy === actor.userId,
          author: c.createdBy,
        })),
        /** Increment 150 (CJAMS notes grid): each note with entry, author, pin and addenda. */
        contactNotes: await contactNoteViews(tx, this.users, contactRows),
        contactSettings: await contactNoteSettings(tx, this.defs),
        // Increment 117 (CJAMS supervisor review): each assessment with its submitted answers and form,
        // so the supervisor reads what was answered before approving.
        assessments: await Promise.all(
          assessmentRows.map(async (a) => {
            const r = await this.responses.get(tx, a.formResponseId).catch(() => null);
            return {
              ...a,
              formKey: r?.formKey ?? null,
              answers: r?.answers ?? null,
              // Increment 147 (CJAMS assessment history grid and section VIII names and times).
              createdByName: names[a.createdBy] ?? null,
              // Video 1 f0207 (CJAMS UPDATED BY): who last changed it (the supervisor once decided).
              updatedByName: names[a.updatedBy] ?? null,
              decidedByName: a.decidedBy ? (names[a.decidedBy] ?? null) : null,
              routedToName: a.routedTo ? (names[a.routedTo] ?? null) : null,
              history: assessmentHistory(history, a.id, names),
            };
          }),
        ),
        /** Increment 205: the follow-up due items on the case (the form rail's linked follow-ups). */
        assessmentFollowUps: await caseFollowUps(tx, this.defs, id),
        /** Increment 117: the completion recommendation (CJAMS Status/Disposition). */
        recommendation: row.recommendation ?? null,
        completionStatus: row.completionStatus ?? null,
        /** Increment 91: the assessment templates with their form and due date (CJAMS assessment templates). */
        // Increment 201: the shared catalogue (gating, counts, legacy only with instances, reassessment).
        assessmentCatalogue: await cpsCatalogue(
          tx,
          { defs: this.defs, codes: this.codes, programs: this.programs },
          id,
          row.startedAt,
          assessmentRows,
        ),
        /** Increment 127: the contact purposes a CPS case offers (investigation.contact-purposes). */
        contactPurposes: await this.contactPurposes(tx),
        requests: await requests(tx, id),
        appeal: appealRow ?? null,
        /** Increment 172: the appeal, finalization and expungement of each allegation. */
        appeals: { stages: appeals.stages, rows: appeals.rows },
        timers: (await this.timers.open(tx, id)).map((t) => ({
          ...t,
          dueAt: t.dueAt.toISOString(),
          overdue: t.dueAt < tx.now,
        })),
        responseMetAt: await firstFaceToFaceAt(tx, this.defs, id),
        // Increment 117: the supervisor reviewing a completion sees the same checklist.
        prerequisites: ['open', 'completion-requested'].includes(row.status)
          ? await this.completion.prerequisites(tx, row)
          : [],
        availableActions: actions,
        history: history.map((h) => ({ ...h, actorName: names[h.actorId] ?? 'System' })),
        connectedServiceCase,
        /** Increment 100 (CJAMS overdue reason pop-up). */
        overduePrompt: await overduePrompt(tx, this.defs, row, actor.userId),
        /** Increment 103 (CJAMS case SUMMARY tab): the intake, and whether anyone is a danger to the worker. */
        intakeSummary: {
          ...(await this.intake.summary(tx, row.reportId)),
          dangerToWorker:
            (
              await this.persons.dangerToWorker(
                tx,
                people.map((p) => p.personId),
              )
            ).length > 0,
        },
        /** Increment 105 (CJAMS "Related cases"): other reports about these people and their cases. */
        /** Increment 120 (CJAMS ASSIGNMENTS): who was assigned, from when to when. */
        assignments: await assignmentHistory(tx, this.caseAssignments, this.users, id),
        /** Increment 125 (CJAMS Decision history): the case's and its intake's approvals. */
        decisions: await decisionHistory(tx, this.approvals, this.users, [id, row.reportId]),
        relatedCases: await this.intake.relatedReports(
          tx,
          people.map((p) => p.personId),
          row.reportId,
        ),
        /** Increment 104 (CJAMS Contacts sub-tabs): meetings, consult reviews, visitation logs. */
        records: await caseRecordsOf(
          tx,
          { defs: this.defs, responses: this.responses },
          'investigation.case',
          id,
        ),
        /** Increment 101: finding notices prepared after completion. */
        notices: (await noticesOf(tx, id)).map((n) => ({
          id: n.id,
          recipientType: n.recipientType,
          recipientName: n.recipientName,
          template: n.template,
          title: n.title,
          body: n.body,
          appealBy: n.appealBy,
          preparedAt: n.preparedAt.toISOString(),
          sentOn: n.sentOn,
          method: n.method,
        })),
        /** Increment 90 (CJAMS findings and Status/Disposition). */
        findingForms: await this.findingForms.view(tx, row, shown),
        links: {
          self: `/api/v1/investigation/cases/${id}`,
          report: `/app/intake/reports/${row.reportId}`,
          ...(connectedServiceCase ? { serviceCase: `/app/casework/cases/${connectedServiceCase.id}` } : {}),
        },
      };
    });
  }

  private async contactPurposes(tx: Tx): Promise<string[]> {
    const out: string[] = [];
    for (const purpose of await this.codes.keys(tx, 'contact-purpose')) {
      const r = await this.defs.decide(tx, 'investigation.contact-purposes', { purpose }).catch(() => null);
      if (r?.outputs[0]?.['offered'] !== false) out.push(purpose);
    }
    return out;
  }
}
