import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { guardianship, livingArrangement, placement, removalEpisode, serviceLog } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { GAP_DISCLOSURE_YES } from '@ccwis/model';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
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
} from '../../workflow/workflow.api.js';
import { type CaseworkCheck, SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { GuardianshipApplication } from './guardianship-application.js';
import { GuardianshipDisclosure } from './guardianship-disclosure.js';
import { GuardianshipSteps } from './guardianship-steps.js';
import { GuardianshipService } from './guardianship.service.js';
import { validatedForm } from './validated-form.js';

type Row = typeof guardianship.$inferSelect;
export type GapDocument = 'application' | 'disclosure';
const FLOW = 'casework.gap-document';
const FORM: Record<GapDocument, string> = {
  application: 'casework.gap-application',
  disclosure: 'casework.gap-disclosure',
};
// Increment 269: generic names in the inbox and the trail.
const TITLE: Record<GapDocument, string> = {
  // Increment 270 (GAP2-10, GAP2-14): the supervisor's inbox names them as the video's reviews.
  application: 'Guardianship application review',
  disclosure: 'Guardianship disclosure review',
};

/** Increment 270 (GAP2-19, GAP3-9): a closing checklist item, required (*) or not, ticked by whom. */
export interface ClosingCheck extends CaseworkCheck {
  /** Marked * in the video: the checklist cannot be saved without it. */
  readonly required: boolean;
  /** Ticked by the worker (the home study); the others come from the records. */
  readonly manual: boolean;
  /** Not met yet, and saving the checklist ends the open records (`finalisation-ends-*`). */
  readonly endsOnSave: boolean;
}

/**
 * Increment 178 (CJAMS GAP, FD 06; S-GAP r74-98): the application and the disclosure checklist,
 * configurable forms each approved by the supervisor, and the closing checklist, whose items 2-5
 * come from the records (custody and guardianship order; removals, placements, living arrangements
 * and service logs ended). The closing checklist is saved only when every item is met.
 */
@Injectable()
export class GuardianshipDocuments implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly court: CourtLink,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    private readonly steps: GuardianshipSteps,
    private readonly application: GuardianshipApplication,
    private readonly disclosure: GuardianshipDisclosure,
    private readonly guardianships: GuardianshipService,
  ) {}

  onModuleInit(): void {
    for (const doc of ['application', 'disclosure'] as const)
      this.registry.register({
        kinds: [`casework.gap-${doc}`],
        decide: (tx, r, d, n, a) => this.decide(tx, doc, r, d, n, a),
        // Increment 268 (GAP1-27, GAP2-13): the inbox opens the planning page on this step.
        link: (recordId, _granted, subject) =>
          subject?.subjectId
            ? `/app/casework/cases/${recordId}/guardianship/${subject.subjectId}/${doc}`
            : undefined,
      });
  }

  save(
    actor: ActorContext,
    id: string,
    doc: GapDocument,
    answers: FormResponse,
    caps: readonly string[],
    ver?: number,
    draft = false,
  ) {
    return this.work(actor, id, caps, ['planning'], async (tx, row) => {
      assertVersion(row.version, ver, 'guardianship');
      if (['submitted', 'approved'].includes(this.status(row, doc)))
        throw new InvalidTransitionError('This document is with the supervisor or already approved.');
      // Increment 268 (GAP2-7): a step waits for the one before it.
      await this.steps.assertOpen(tx, row, doc);
      // Increment 270 (GAP2-8): items 1-5 and the disclosure date are the system's, not the worker's.
      const given = doc === 'disclosure' ? await this.disclosure.prepare(tx, row, answers) : answers;
      // Increment 269 (GAP1-22): a draft keeps what is given without the required checks; sending
      // checks everything.
      const { definition, version } = await validatedForm(
        tx,
        this.defs,
        this.codes,
        FORM[doc],
        given,
        {},
        { draft },
      );
      if (doc === 'application') await this.assertProviderIds(tx, answers);
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: 'casework.guardianship',
        subjectId: id,
        answers: given,
      });
      await this.audit(tx, row.caseId, `casework.gap-${doc}-saved`, { guardianshipId: id });
      // Increment 269 (GAP1-18): the guardians filled in from the placement stay with the application.
      return this.update(
        tx,
        row,
        doc === 'application'
          ? { applicationResponseId: responseId, ...(await this.application.pinGuardians(tx, row)) }
          : { disclosureResponseId: responseId },
      );
    });
  }

  /** Increment 189 (GAP-6; MAP r450-454): the secondary and successor guardians' provider IDs exist. */
  private async assertProviderIds(tx: Tx, answers: FormResponse): Promise<void> {
    const fields = ['secondaryProviderId', 'successorProviderId'] as const;
    const given = fields.filter((f) => typeof answers[f] === 'string' && String(answers[f]).trim());
    if (!given.length) return;
    const known = new Set((await this.providers.list(tx)).map((p) => p.externalId.toLowerCase()));
    const unknown = given.filter((f) => !known.has(String(answers[f]).trim().toLowerCase()));
    if (unknown.length)
      throw new ValidationError(
        'Enter the provider ID of a known provider.',
        unknown.map((field) => ({ field, code: 'UNKNOWN_PROVIDER', message: 'No provider has this ID' })),
      );
  }

  submit(actor: ActorContext, id: string, doc: GapDocument, caps: readonly string[]) {
    return this.work(actor, id, caps, ['planning'], async (tx, row, caseNumber) => {
      await this.steps.assertOpen(tx, row, doc);
      // Increment 270 (GAP2-9): items 1-5 are answered again from the records when it is sent.
      if (doc === 'disclosure') await this.disclosure.assertDerivedYes(tx, row);
      const responseId = doc === 'application' ? row.applicationResponseId : row.disclosureResponseId;
      const answers = responseId ? (await this.responses.get(tx, responseId)).answers : null;
      // Increment 269 (GAP1-46): the application's own rules (form, guardians, dates, signatures).
      if (doc === 'application') await this.application.assertReady(tx, row, answers);
      // "All checkmarks must be checked before Supervisor Approval" (FD 06 img1, img10).
      const missing = !answers
        ? ['form']
        : doc === 'application'
          ? []
          : GAP_DISCLOSURE_YES.filter((k) => answers[k] !== 'yes');
      if (missing.length)
        throw new ValidationError(
          'Every checklist item must be Yes before the supervisor approves it.',
          missing.map((field) => ({ field, code: 'REQUIRED', message: 'Not yet' })),
        );
      const { definition } = await this.defs.currentWorkflow(tx, FLOW);
      const next = planTransition(
        definition,
        this.status(row, doc),
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => g === 'recorded',
      );
      const updated = await this.update(
        tx,
        row,
        doc === 'application' ? { applicationStatus: next.to } : { disclosureStatus: next.to },
      );
      await this.approvals.submit(tx, {
        subjectType: 'casework.guardianship',
        subjectId: id,
        recordType: SERVICE_CASE_RECORD,
        recordId: row.caseId,
        kind: `casework.gap-${doc}`,
        title: `${TITLE[doc]} · ${caseNumber}`,
        summary: TITLE[doc],
        dueAt: addHours(tx.now, 48),
      });
      await this.audit(tx, row.caseId, `casework.gap-${doc}-submitted`, { guardianshipId: id });
      return updated;
    });
  }

  /**
   * The closing checklist (FD 06 ¶78-79; img15, img8). Increment 270 (GAP2-19, GAP3-9): item 1, the
   * home study, is the worker's tick (with the reminder to upload its document); items 2-5 come from
   * the records. Items 1-3 are required; items 4 and 5 are met when nothing is open, or ended by the
   * save when the agency's `finalisation-ends-*` requirement says so.
   */
  async closingChecks(tx: Tx, row: Row, homeStudy = row.homeStudyConfirmed): Promise<ClosingCheck[]> {
    const order = (await this.court.ordersForChild(tx, row.caseId, row.childPersonId)).find(
      (o) => o.type === 'guardianship-granted',
    );
    const episodes = await tx.db
      .select({ id: removalEpisode.id, status: removalEpisode.status })
      .from(removalEpisode)
      .where(and(eq(removalEpisode.caseId, row.caseId), eq(removalEpisode.childPersonId, row.childPersonId)));
    const ids = episodes.map((e) => e.id);
    const openPlacements = ids.length
      ? await tx.db
          .select({ id: placement.id })
          .from(placement)
          .where(
            and(
              inArray(placement.episodeId, ids),
              inArray(placement.status, ['approved', 'submitted']),
              isNull(placement.endAt),
            ),
          )
      : [];
    const openArrangements = await tx.db
      .select({ id: livingArrangement.id })
      .from(livingArrangement)
      .where(
        and(
          eq(livingArrangement.childPersonId, row.childPersonId),
          eq(livingArrangement.caseId, row.caseId),
          isNull(livingArrangement.endAt),
        ),
      );
    const openLogs = (
      await tx.db
        .select({ personIds: serviceLog.personIds })
        .from(serviceLog)
        .where(
          and(eq(serviceLog.caseId, row.caseId), isNull(serviceLog.actualEnd), isNull(serviceLog.deletedAt)),
        )
    ).filter((l) => l.personIds.length === 0 || l.personIds.includes(row.childPersonId));
    const ended = episodes.every((e) => e.status === 'ended') && openPlacements.length === 0;
    const endsArrangements =
      (await this.guardianships.requirement(tx, 'finalisation-ends-living-arrangements')) === 1;
    const endsLogs = (await this.guardianships.requirement(tx, 'finalisation-ends-service-logs')) === 1;
    const c = (
      key: string,
      label: string,
      met: boolean,
      detail: string,
      extra: { required?: boolean; manual?: boolean; endsOnSave?: boolean } = {},
    ): ClosingCheck => ({
      key,
      label,
      met,
      detail,
      required: extra.required ?? false,
      manual: extra.manual ?? false,
      endsOnSave: !met && (extra.endsOnSave ?? false),
    });
    const open = (n: number, ends: boolean) =>
      n === 0 ? 'None open' : `${n} open${ends ? ': ended when the checklist is saved' : ''}`;
    return [
      c(
        'home-study',
        'Caregiver completed a comprehensive home study',
        homeStudy,
        homeStudy
          ? `Ticked by the worker${row.homeStudyOn ? ` (home study ${row.homeStudyOn})` : ''}`
          : 'Tick when the home study is complete and its document is uploaded',
        { required: true, manual: true },
      ),
      c(
        'court-award',
        'The caregiver is awarded custody and guardianship by the court in order to receive the assistance',
        Boolean(order),
        order?.orderedOn ?? 'No order of custody and guardianship in Court',
        { required: true },
      ),
      c(
        'removals-ended',
        'All placements and removals have been end dated',
        ended,
        ended ? 'Ended' : 'A removal or placement is still open',
        { required: true },
      ),
      c(
        'arrangements-ended',
        'All living arrangements have been end-dated',
        openArrangements.length === 0,
        open(openArrangements.length, endsArrangements),
        { endsOnSave: endsArrangements },
      ),
      c(
        'logs-ended',
        'All service logs have been end-dated',
        openLogs.length === 0,
        open(openLogs.length, endsLogs),
        { endsOnSave: endsLogs },
      ),
    ];
  }

  /**
   * Increment 270 (Q6; GAP2-19, GAP3-9): SAVE on the closing checklist. Needs the worker's home study
   * tick and items 2-3; items 4-5 are met or ended by the save. Saving grants the guardianship (the
   * former "Finalise the guardianship", with all its guards and effects) and unlocks the Subsidy rate
   * step. A guardianship finalised before this release saves its checklist without finalising again.
   */
  saveClosing(
    actor: ActorContext,
    id: string,
    input: { homeStudyConfirmed: boolean },
    caps: readonly string[],
  ) {
    return this.work(actor, id, caps, ['planning', 'finalised'], async (tx, row, caseNumber) => {
      // Increment 268 (GAP2-7): "Complete the disclosure checklist first."
      await this.steps.assertOpen(tx, row, 'closing');
      if (row.closingCompletedOn) throw new InvalidTransitionError('The closing checklist is already saved.');
      const checks = await this.closingChecks(tx, row, input.homeStudyConfirmed);
      const unmet = checks.filter((x) => !x.met && !x.endsOnSave);
      if (unmet.length)
        throw new ValidationError(
          'Every closing checklist item must be met before it is saved.',
          unmet.map((x) =>
            x.manual
              ? {
                  field: 'homeStudyConfirmed',
                  code: 'NOT_MET',
                  message: 'Tick "Caregiver completed a comprehensive home study"',
                }
              : { field: x.key, code: 'NOT_MET', message: x.detail },
          ),
        );
      const today = await this.calendar.today(tx);
      const saved = await this.update(tx, row, { homeStudyConfirmed: true, closingCompletedOn: today });
      await this.audit(tx, row.caseId, 'casework.gap-closing-saved', { guardianshipId: id });
      return row.status === 'planning' ? this.guardianships.finaliseIn(tx, saved, caseNumber, caps) : saved;
    });
  }

  async documents(tx: Tx, row: Row) {
    const answers = async (rid: string | null) => (rid ? (await this.responses.get(tx, rid)).answers : null);
    return {
      application: { status: row.applicationStatus, answers: await answers(row.applicationResponseId) },
      disclosure: {
        status: row.disclosureStatus,
        answers: await answers(row.disclosureResponseId),
        // Increment 270 (GAP2-8): items 1-5 from the records and what a new checklist starts with.
        derived: await this.disclosure.derived(tx, row),
        prefill: await this.disclosure.prefill(tx, row),
      },
      closing: {
        completedOn: row.closingCompletedOn,
        homeStudyConfirmed: row.homeStudyConfirmed,
        checks: await this.closingChecks(tx, row),
      },
    };
  }

  private async decide(
    tx: Tx,
    doc: GapDocument,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, r.subjectId));
    if (!row) throw new NotFoundError('Guardianship not found');
    const { definition } = await this.defs.currentWorkflow(tx, FLOW);
    const action = d === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, this.status(row, doc), action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', r.submittedBy, actor);
    // Increment 269 (GAP1-46): a paper-signed application needs its signed copy first.
    if (action === 'approve' && doc === 'application')
      await this.application.assertApprovable(
        tx,
        row,
        row.applicationResponseId ? (await this.responses.get(tx, row.applicationResponseId)).answers : null,
      );
    await this.update(
      tx,
      row,
      doc === 'application' ? { applicationStatus: next.to } : { disclosureStatus: next.to },
    );
    await this.audit(tx, row.caseId, `casework.gap-${doc}-${next.to}`, { guardianshipId: row.id, note });
  }

  private status(row: Row, doc: GapDocument): string {
    return doc === 'application' ? row.applicationStatus : row.disclosureStatus;
  }

  private async update(tx: Tx, current: Row, changes: Partial<Row>) {
    const [row] = await tx.db
      .update(guardianship)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(guardianship.id, current.id), eq(guardianship.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this guardianship. Reload it.');
    return row;
  }

  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    statuses: readonly string[],
    fn: (tx: Tx, row: Row, caseNumber: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, id));
      if (!row) throw new NotFoundError('Guardianship not found');
      const c = await loadCase(tx, row.caseId);
      assertFamilyWorker(c, actor.userId, caps);
      if (!statuses.includes(row.status))
        throw new InvalidTransitionError('This guardianship cannot be changed in its current state.');
      return fn(tx, row, c.caseNumber);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
