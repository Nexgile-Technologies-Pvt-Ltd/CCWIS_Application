import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { allegationAppeal, allegationFinding, appealStage, investigationParticipant } from '@ccwis/db';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { INTAKE_READER, type IntakeReader, type ReportFacts } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD } from '../investigation.api.js';
import { type AllegationAppealRow, appealsOf, maltreatorOf } from './allegation-appeal-view.js';
import {
  assertCanSee,
  findings,
  type InvestigationRow,
  loadInvestigation,
  participants,
  saveInvestigation,
} from './investigation.store.js';
import { refreshRetention } from './retention.js';

interface Ctx {
  readonly row: InvestigationRow;
  readonly facts: ReportFacts;
  readonly appeal: AllegationAppealRow;
  readonly finding: string;
}

export interface FinalizeInput {
  readonly finalFinding: string;
  readonly finalizedOn: string;
  readonly comment?: string | undefined;
  readonly approve: boolean;
}

export interface ExpungeInput {
  readonly action?: string | null | undefined;
  readonly doNotExpunge: boolean;
  readonly manualExpungementComplete: boolean;
  readonly lawEnforcementResult?: string | undefined;
  readonly narrative?: string | undefined;
}

/**
 * Increment 172 (CJAMS CPS-IR "Appeal and Expungement", S3-IR rows 62–71; screen-to-column mapping,
 * sheet Appeal): the appeal worker records each allegation's appeal stage by stage, finalizes it and,
 * on a court order, expunges it — one alleged maltreator and allegation at a time. Every change is
 * audited; the case's disposition and retention follow the allegations' findings.
 */
@Injectable()
export class AllegationAppealService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** One stage of the appeal (S3-IR row 64: the OAH decision changes the finding). */
  saveStage(
    actor: ActorContext,
    id: string,
    allegationId: string,
    stage: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, allegationId, caps, expected, ['appeal'], async (tx, c) => {
      await assertCodes(tx, this.codes, [{ field: 'stage', table: 'appeal-stage', value: stage }]);
      const out = (await this.defs.decide(tx, 'cps-ir.appeal-stages', { stage })).outputs[0];
      const formKey = String(out?.['form'] ?? '');
      if (!formKey) throw new ValidationError('This appeal stage has no form.');
      const responseId = await this.saveForm(tx, formKey, answers, id);
      const raw = answers[String(out?.['decisionField'] ?? '')];
      const decision = typeof raw === 'string' && raw ? raw : null;
      await tx.db
        .insert(appealStage)
        .values({
          agencyId: actor.agencyId,
          investigationId: id,
          allegationAppealId: c.appeal.id,
          stage,
          formResponseId: responseId,
          decision,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .onConflictDoUpdate({
          target: [appealStage.allegationAppealId, appealStage.stage],
          set: { formResponseId: responseId, decision, updatedBy: actor.userId, updatedAt: tx.now },
        });
      const finding = decision
        ? String(
            (await this.defs.decide(tx, 'cps-ir.appeal-decision-finding', { decision })).outputs[0]?.[
              'finding'
            ] ?? '',
          )
        : '';
      if (finding) {
        await this.updateAppeal(tx, c.appeal, { appealedFinding: finding });
        await this.setFinding(tx, c, finding);
      }
      await tx.audit({
        action: 'investigation.appeal-stage-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { finding: c.finding },
        after: { allegationId, stage, decision, finding: finding || c.finding },
      });
    });
  }

  /** CJAMS "Finalized" pop-up: Final Finding, Finalized Date, Worker Comments; SAVE or Approve. */
  finalize(
    actor: ActorContext,
    id: string,
    allegationId: string,
    input: FinalizeInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, allegationId, caps, expected, ['appeal'], async (tx, c) => {
      await assertCodes(tx, this.codes, [
        { field: 'finalFinding', table: 'finding', value: input.finalFinding },
      ]);
      if (c.appeal.finalizeStatus === 'approved')
        throw new InvalidTransitionError('This allegation is already finalized.');
      await this.updateAppeal(tx, c.appeal, {
        finalFinding: input.finalFinding,
        finalizedOn: input.finalizedOn,
        finalizeComment: input.comment ?? null,
        finalizeStatus: input.approve ? 'approved' : 'saved',
        finalizedBy: actor.userId,
      });
      if (input.approve) await this.setFinding(tx, c, input.finalFinding);
      await tx.audit({
        action: input.approve ? 'investigation.appeal-finalized' : 'investigation.appeal-finalize-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { finding: c.finding },
        after: { allegationId, finalFinding: input.finalFinding, finalizedOn: input.finalizedOn },
      });
    });
  }

  /**
   * Manual expungement of one allegation by court order (FD01; S3-IR rows 68–71): an unnamed option
   * creates an unnamed person card, makes it the alleged maltreator and takes the role off the named
   * person when no other allegation names them; "Remove maltreator" takes the allegation and its
   * information off the case for regular users (flagged, never deleted: D1-4).
   */
  expunge(
    actor: ActorContext,
    id: string,
    allegationId: string,
    input: ExpungeInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, allegationId, caps, expected, ['appeal', 'appeal-decided'], async (tx, c) => {
      const action = input.action ?? null;
      if (input.doNotExpunge && action)
        throw new ValidationError('Choose an option or "Do not expunge", not both.');
      if (action && c.appeal.expungementAction && c.appeal.expungementAction !== action)
        throw new InvalidTransitionError('An expungement option is already recorded for this allegation.');
      const fields: Partial<AllegationAppealRow> = {
        doNotExpunge: input.doNotExpunge,
        manualExpungementComplete: input.manualExpungementComplete,
        lawEnforcementResult: input.lawEnforcementResult ?? null,
        expungementNarrative: input.narrative ?? null,
      };
      if (action && !c.appeal.expungementAction) Object.assign(fields, await this.applyOption(tx, c, action));
      await this.updateAppeal(tx, c.appeal, fields);
      await tx.audit({
        action: input.doNotExpunge
          ? 'investigation.expungement-declined'
          : action
            ? 'investigation.allegation-expunged'
            : 'investigation.expungement-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { finding: c.finding },
        after: { allegationId, action, manualExpungementComplete: input.manualExpungementComplete },
      });
      if (action && !c.appeal.expungementAction)
        await tx.publish({
          name: INVESTIGATION_EVENTS.allegationExpunged,
          aggregateId: id,
          payload: { allegationId, action },
        });
    });
  }

  private async applyOption(tx: Tx, c: Ctx, action: string): Promise<Partial<AllegationAppealRow>> {
    await assertCodes(tx, this.codes, [{ field: 'action', table: 'expungement-action', value: action }]);
    const effect = (await this.defs.decide(tx, 'cps-ir.expungement-option', { action })).outputs[0];
    if (!effect) throw new ValidationError('That is not an expungement option for one allegation.');
    const named = maltreatorOf(c.facts, [c.appeal]).get(c.appeal.allegationId) ?? null;
    const out: Partial<AllegationAppealRow> = { expungementAction: action };
    if (effect['unnamed'] === true) {
      const card = await this.persons.register(tx, {
        givenName: 'Unnamed',
        familyName: 'Unnamed',
        birthDate: null,
        reason: 'Manual expungement by court order: unnamed alleged maltreator',
      });
      await tx.db.insert(investigationParticipant).values({
        agencyId: tx.actor.agencyId,
        investigationId: c.row.id,
        personId: card.id,
        roles: ['alleged-maltreator'],
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
      Object.assign(out, { originalMaltreatorPersonId: named, unnamedPersonId: card.id });
    }
    if (effect['removeMaltreator'] === true) {
      out.maltreatorRemoved = true;
      await tx.db
        .update(allegationFinding)
        .set({ expungedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
        .where(
          and(
            eq(allegationFinding.investigationId, c.row.id),
            eq(allegationFinding.allegationId, c.appeal.allegationId),
          ),
        );
    }
    const finding = String(effect['finding'] ?? '');
    if (finding) {
      out.modifiedFinding = finding;
      await this.setFinding(tx, c, finding);
    }
    if (named) await this.dropMaltreatorRole(tx, c, { ...c.appeal, ...out }, named);
    return out;
  }

  /** The named person keeps the alleged-maltreator role while another live allegation names them. */
  private async dropMaltreatorRole(tx: Tx, c: Ctx, changed: AllegationAppealRow, personId: string) {
    const appeals = (await appealsOf(tx, c.row.id)).map((a) => (a.id === changed.id ? changed : a));
    const expunged = new Set(
      (await findings(tx, c.row.id)).filter((f) => f.expungedAt).map((f) => f.allegationId),
    );
    const stillNamed = [...maltreatorOf(c.facts, appeals)].some(
      ([a, p]) => p === personId && !expunged.has(a),
    );
    if (stillNamed) return;
    const participant = (await participants(tx, c.row.id)).find((p) => p.personId === personId);
    if (!participant?.roles.includes('alleged-maltreator')) return;
    await tx.db
      .update(investigationParticipant)
      .set({
        roles: participant.roles.filter((r) => r !== 'alleged-maltreator'),
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(investigationParticipant.id, participant.id));
  }

  private async setFinding(tx: Tx, c: Ctx, finding: string) {
    await tx.db
      .update(allegationFinding)
      .set({ finding, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(
        and(
          eq(allegationFinding.investigationId, c.row.id),
          eq(allegationFinding.allegationId, c.appeal.allegationId),
        ),
      );
  }

  private async updateAppeal(tx: Tx, appeal: AllegationAppealRow, fields: Partial<AllegationAppealRow>) {
    await tx.db
      .update(allegationAppeal)
      .set({ ...fields, version: appeal.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(allegationAppeal.id, appeal.id));
  }

  /**
   * The appeal worker assigned to the case, on a case in one of the statuses; the allegation's
   * appeal row is created on first use. The case version moves (If-Match), and the case's
   * disposition and retention dates follow the findings.
   */
  private work(
    actor: ActorContext,
    id: string,
    allegationId: string,
    caps: readonly string[],
    expected: number | undefined,
    statuses: readonly string[],
    fn: (tx: Tx, c: Ctx) => Promise<void>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if (row.appealWorkerId !== actor.userId)
        throw new ForbiddenError('This appeal is assigned to another worker.');
      assertVersion(row.version, expected, 'case');
      if (!statuses.includes(row.status))
        throw new InvalidTransitionError('This case is not open for this appeal step.');
      const facts = await this.intake.facts(tx, row.reportId);
      const found = (await findings(tx, id)).find((f) => f.allegationId === allegationId);
      if (!found) throw new ValidationError('This allegation has no finding to appeal.');
      if (found.expungedAt) throw new InvalidTransitionError('This allegation has been expunged.');
      const appeal = await this.ensure(tx, row, allegationId, found.finding);
      await fn(tx, { row, facts, appeal, finding: found.finding });
      const outcome = await refreshRetention(
        tx,
        { defs: this.defs, intake: this.intake, calendar: this.calendar },
        row,
      );
      const saved = await saveInvestigation(tx, row, {
        disposition: outcome.disposition,
        ...(row.expungementEligibleOn
          ? { expungementEligibleOn: outcome.eligible, expungementRuleRef: outcome.ref }
          : {}),
      });
      await tx.publish({
        name: INVESTIGATION_EVENTS.allegationAppealed,
        aggregateId: id,
        payload: { allegationId },
      });
      return { id, version: saved.version };
    });
  }

  private async ensure(tx: Tx, row: InvestigationRow, allegationId: string, finding: string) {
    const [existing] = await tx.db
      .select()
      .from(allegationAppeal)
      .where(
        and(eq(allegationAppeal.investigationId, row.id), eq(allegationAppeal.allegationId, allegationId)),
      );
    if (existing) return existing;
    const [created] = await tx.db
      .insert(allegationAppeal)
      .values({
        agencyId: tx.actor.agencyId,
        investigationId: row.id,
        allegationId,
        investigationFinding: finding,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    return created!;
  }

  private async saveForm(tx: Tx, formKey: string, answers: FormResponse, investigationId: string) {
    const { definition, version } = await this.defs.form(tx, formKey);
    const options = new Map<string, string[]>();
    for (const f of definition.sections.flatMap((s) => s.fields))
      if (f.codeTable && !options.has(f.codeTable))
        options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
    const problems = validateResponse(definition, answers, (t) => options.get(t) ?? []);
    if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
    return this.responses.save(tx, {
      formKey: definition.key,
      formVersion: version,
      subjectType: INVESTIGATION_RECORD,
      subjectId: investigationId,
      answers,
    });
  }
}
