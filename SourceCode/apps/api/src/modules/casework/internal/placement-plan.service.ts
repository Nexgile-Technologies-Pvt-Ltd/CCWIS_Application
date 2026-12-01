import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { placementPlan, placementPlanSignature } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { type CaseworkCheck, type RemovalFacts, SERVICE_CASE_RECORD } from '../casework.api.js';
import { loadCase } from './casework.store.js';
import { RemovalListeners } from './removal-listeners.js';
import { RemovalService } from './removal.service.js';
import { fieldError, type RemovalRow } from './removal.store.js';
import { validatedForm } from './validated-form.js';

type PlanRow = typeof placementPlan.$inferSelect;
const WORKFLOW = 'casework.placement-plan';
const FORM = 'casework.placement-plan';
const SETTINGS = 'casework.placement-plan';
const timerKey = (episodeId: string) => `placement-plan-due:${episodeId}`;

export interface SignatureInput {
  readonly role: string;
  readonly name: string;
  readonly signedOn?: string | undefined;
  readonly notSignedReason?: string | undefined;
}

/**
 * The out-of-home placement plan (Minn. Stat. 260C.212 subd. 1; increment 28): a version per child
 * and removal with the configured form, the signatures, completion and the court's approval. An
 * approved removal starts the due timer (`due-days` of `casework.placement-plan`; 0 = not used).
 */
@Injectable()
export class PlacementPlanService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly removals: RemovalService,
    private readonly listeners: RemovalListeners,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  onModuleInit(): void {
    this.listeners.addRemovalListener({ removalApproved: (tx, facts) => this.startTimer(tx, facts) });
  }

  private async setting(tx: Tx, key: string): Promise<string> {
    return String((await this.defs.decide(tx, SETTINGS, { setting: key })).outputs[0]?.['value'] ?? '');
  }

  private async startTimer(tx: Tx, facts: RemovalFacts): Promise<void> {
    const days = Number(await this.setting(tx, 'due-days'));
    if (!(days > 0)) return;
    const worker = (await loadCase(tx, facts.caseId)).familyWorkerId;
    await this.timers.start(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: facts.caseId,
      key: timerKey(facts.removalId),
      label: `Out-of-home placement plan due · ${facts.caseNumber}`,
      dueAt: addHours(facts.removedAt, days * 24),
      ...(worker ? { ownerUserId: worker } : {}),
      ruleRef: `${SETTINGS}#due-days`,
    });
  }

  start(actor: ActorContext, removalId: string, caps: readonly string[]) {
    return this.removals.editable(
      actor,
      removalId,
      caps,
      ['in-care', 'exit-requested'],
      async (tx, removal) => {
        const versions = await this.versions(tx, removalId);
        if (versions.some((v) => v.status === 'draft'))
          throw new InvalidTransitionError('Finish the draft plan first.');
        const { definition } = await this.defs.currentWorkflow(tx, WORKFLOW);
        const [row] = await tx.db
          .insert(placementPlan)
          .values({
            agencyId: actor.agencyId,
            caseId: removal.caseId,
            episodeId: removalId,
            childPersonId: removal.childPersonId,
            versionNo: (versions[0]?.versionNo ?? 0) + 1,
            status: definition.initial,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();
        await this.audit(tx, removal.caseId, 'casework.placement-plan-started', { planId: row?.id });
        return row;
      },
    );
  }

  saveForm(
    actor: ActorContext,
    planId: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, planId, caps, async (tx, plan) => {
      assertVersion(plan.version, expected, 'placement plan');
      const { definition, version } = await validatedForm(tx, this.defs, this.codes, FORM, answers);
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: 'casework.placement-plan',
        subjectId: planId,
        answers,
      });
      await this.audit(tx, plan.caseId, 'casework.placement-plan-saved', { planId });
      return this.save(tx, plan, { responseId });
    });
  }

  /** Replaces the signatures of a draft plan (the earlier rows are kept, marked deleted). */
  saveSignatures(
    actor: ActorContext,
    planId: string,
    input: readonly SignatureInput[],
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, planId, caps, async (tx, plan) => {
      assertVersion(plan.version, expected, 'placement plan');
      await assertCodes(
        tx,
        this.codes,
        input.map((s) => ({ field: 'role', table: 'plan-signatory', value: s.role })),
      );
      const today = await this.calendar.today(tx);
      for (const s of input) {
        if (s.signedOn && s.signedOn > today)
          throw fieldError('signedOn', 'IN_FUTURE', 'A signature date cannot be in the future.');
        if (!s.signedOn && !s.notSignedReason?.trim())
          throw fieldError('signedOn', 'REQUIRED', `Give the date ${s.name} signed, or why they did not.`);
      }
      await tx.db
        .update(placementPlanSignature)
        .set({ deletedAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(placementPlanSignature.planId, planId), isNull(placementPlanSignature.deletedAt)));
      for (const s of input)
        await tx.db.insert(placementPlanSignature).values({
          agencyId: actor.agencyId,
          planId,
          role: s.role,
          name: s.name.trim(),
          signedOn: s.signedOn ?? null,
          notSignedReason: s.notSignedReason?.trim() || null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await this.audit(tx, plan.caseId, 'casework.placement-plan-signatures', {
        planId,
        count: input.length,
      });
      return this.save(tx, plan, {});
    });
  }

  async checks(tx: Tx, plan: PlanRow): Promise<CaseworkCheck[]> {
    const required = (await this.setting(tx, 'required-signatures'))
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
    const signed = new Set((await this.signatures(tx, plan.id)).map((s) => s.role));
    const missing = required.filter((r) => !signed.has(r));
    return [
      {
        key: 'plan-recorded',
        label: 'The plan is written',
        met: Boolean(plan.responseId),
        detail: plan.responseId ? 'Recorded' : 'Missing',
      },
      {
        key: 'signatures-recorded',
        label: 'Required signatures recorded (signed, or why not)',
        met: missing.length === 0,
        detail: missing.length ? `Missing: ${missing.join(', ')}` : 'Recorded',
      },
    ];
  }

  complete(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.work(actor, planId, caps, async (tx, plan) => {
      const { definition } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const checks = await this.checks(tx, plan);
      const next = planTransition(
        definition,
        plan.status,
        'complete',
        { userId: actor.userId, roles: caps },
        (g) => Boolean(checks.find((c) => c.key === g)?.met),
      );
      for (const v of await this.versions(tx, plan.episodeId))
        if (v.status === 'completed') await this.save(tx, v, { status: 'superseded' });
      const updated = await this.save(tx, plan, {
        status: next.to,
        completedOn: await this.calendar.today(tx),
      });
      await this.timers.satisfy(tx, plan.caseId, timerKey(plan.episodeId));
      await this.audit(tx, plan.caseId, 'casework.placement-plan-completed', { planId });
      return updated;
    });
  }

  /** The court approved the completed plan (as appropriate, 260C.212 subd. 1(b)). */
  courtApproval(
    actor: ActorContext,
    planId: string,
    approvedOn: string,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const plan = await this.load(tx, planId);
      await this.removals.editableIn(tx, plan.episodeId, caps, ['in-care', 'exit-requested', 'ended']);
      if (plan.status !== 'completed')
        throw new InvalidTransitionError('Only a completed plan is approved by the court.');
      assertVersion(plan.version, expected, 'placement plan');
      if (approvedOn > (await this.calendar.today(tx)) || (plan.completedOn && approvedOn < plan.completedOn))
        throw fieldError(
          'approvedOn',
          'DATE',
          'The approval date must be after completion and not in the future.',
        );
      await this.audit(tx, plan.caseId, 'casework.placement-plan-court-approved', { planId, approvedOn });
      return this.save(tx, plan, { courtApprovedOn: approvedOn });
    });
  }

  async list(tx: Tx, removal: RemovalRow) {
    const out = [];
    for (const p of await this.versions(tx, removal.id))
      out.push({
        id: p.id,
        versionNo: p.versionNo,
        version: p.version,
        status: p.status,
        completedOn: p.completedOn,
        courtApprovedOn: p.courtApprovedOn,
        answers: p.responseId ? (await this.responses.get(tx, p.responseId)).answers : null,
        signatures: (await this.signatures(tx, p.id)).map((s) => ({
          role: s.role,
          name: s.name,
          signedOn: s.signedOn,
          notSignedReason: s.notSignedReason,
        })),
        checks: p.status === 'draft' ? await this.checks(tx, p) : [],
      });
    return out;
  }

  private signatures(tx: Tx, planId: string) {
    return tx.db
      .select()
      .from(placementPlanSignature)
      .where(and(eq(placementPlanSignature.planId, planId), isNull(placementPlanSignature.deletedAt)))
      .orderBy(asc(placementPlanSignature.createdAt));
  }

  private versions(tx: Tx, episodeId: string) {
    return tx.db
      .select()
      .from(placementPlan)
      .where(eq(placementPlan.episodeId, episodeId))
      .orderBy(desc(placementPlan.versionNo));
  }

  private async load(tx: Tx, id: string): Promise<PlanRow> {
    const [row] = await tx.db.select().from(placementPlan).where(eq(placementPlan.id, id));
    if (!row) throw new NotFoundError('Placement plan not found');
    return row;
  }

  private async save(tx: Tx, current: PlanRow, changes: Partial<PlanRow>) {
    const [row] = await tx.db
      .update(placementPlan)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(placementPlan.id, current.id), eq(placementPlan.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this plan. Reload it.');
    return row;
  }

  private work<T>(
    actor: ActorContext,
    planId: string,
    caps: readonly string[],
    fn: (tx: Tx, plan: PlanRow) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const plan = await this.load(tx, planId);
      await this.removals.editableIn(tx, plan.episodeId, caps, ['in-care', 'exit-requested']);
      if (plan.status !== 'draft') throw new InvalidTransitionError('This plan is not a draft.');
      return fn(tx, plan);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
