import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { planCandidacy, planItem } from '@ccwis/db';
import { Body, Controller, Headers, Inject, Injectable, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertPlanItem } from './service-plan-rules.js';
import { ageReason, candidacyValues } from './plan-candidacy-rules.js';
import { assertVersionFields } from './service-plan-version.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';

export { candidaciesOf } from './service-plan-rules.js';
import {
  assertFamilyWorker,
  loadCase,
  loadPlan,
  members,
  savePlan,
  type ServicePlanRow,
} from './casework.store.js';

/**
 * The in-home service plan, CJAMS parity (increment 92): the plan's name and period, the status and
 * comments of goals, objectives and actions (progress can be recorded on an approved version), and
 * the per-child candidacy determination (Family First prevention or traditional, the evidence-based
 * practice referral and use). The family worker changes them; each change is audited.
 */
@Injectable()
export class ServicePlanDetailService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  header(
    actor: ActorContext,
    planId: string,
    input: HeaderInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, planId, caps, true, async (tx, plan) => {
      assertVersion(plan.version, expected, 'plan'); // Increment 132 (F4 phase 1).
      // Increment 151: the name stays filled; the period and persons benefiting are the version's.
      await assertVersionFields(tx, plan.caseId, {
        ...input,
        startOn: input.startOn ?? plan.startOn,
        endOn: input.endOn ?? plan.endOn,
      });
      await savePlan(tx, plan, { ...input });
      await tx.audit({
        action: 'casework.plan-header-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, ...input },
      });
    });
  }

  /** On a draft or returned version anything may change; on an approved one, status and comments only. */
  item(
    actor: ActorContext,
    planId: string,
    itemId: string,
    input: ItemInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, planId, caps, false, async (tx, plan) => {
      const open = plan.status === 'draft' || plan.status === 'returned';
      if (!open && plan.status !== 'approved')
        throw new InvalidTransitionError('This plan version is not open for changes.');
      const progressOnly = Object.keys(input).every((k) => k === 'status' || k === 'comments');
      if (!open && !progressOnly)
        throw new InvalidTransitionError('An approved plan records progress only: status and comments.');
      await assertCodes(tx, this.codes, [
        { field: 'status', table: 'plan-item-status', value: input.status },
        { field: 'code', table: 'service-plan-goal', value: input.code },
        { field: 'relatedNeeds', table: 'need', value: input.relatedNeeds },
        { field: 'relatedStrengths', table: 'strength', value: input.relatedStrengths },
      ]);
      const [row] = await tx.db
        .select()
        .from(planItem)
        .where(and(eq(planItem.id, itemId), eq(planItem.planId, plan.id), isNull(planItem.deletedAt)));
      if (!row) throw new NotFoundError('Plan item not found');
      assertVersion(row.version, expected, 'plan item');
      // Increment 123: an edit keeps the fields casework.plan-item-required asks for.
      if (!progressOnly) await assertPlanItem(tx, this.defs, plan, { ...row, ...input });
      if (
        input.responsiblePersonId &&
        !(await members(tx, plan.caseId)).some((m) => m.personId === input.responsiblePersonId)
      )
        throw new ValidationError('Choose someone on the case as the person responsible.');
      const [saved] = await tx.db
        .update(planItem)
        .set({ ...input, version: row.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(planItem.id, itemId), eq(planItem.version, row.version)))
        .returning({ id: planItem.id });
      if (!saved) throw new ConcurrencyConflictError('Someone else changed this plan item. Reload it.');
      await tx.audit({
        action: 'casework.plan-item-updated',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        before: { status: row.status },
        after: { planId: plan.id, itemId, ...input },
      });
    });
  }

  candidacy(
    actor: ActorContext,
    planId: string,
    childPersonId: string,
    input: CandidacyInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, planId, caps, true, async (tx, plan) => {
      await assertCodes(tx, this.codes, [
        { field: 'track', table: 'candidacy-track', value: input.track },
        { field: 'criteria', table: 'candidacy-criterion', value: input.criteria },
        { field: 'ebpUtilization', table: 'ebp-utilization', value: input.ebpUtilization ?? undefined },
        { field: 'ebpReason', table: 'ebp-reason', value: input.ebpReason ?? undefined },
      ]);
      const child = (await members(tx, plan.caseId)).find((m) => m.personId === childPersonId);
      if (!child?.roles.includes('child')) throw new ValidationError('Choose a child on the case.');
      const values = await candidacyValues(tx, this.defs, input);
      // Increment 236 (B12 "Youth Not Eligibility based on Age", OOH-38 "eligible by age"): the
      // reason casework.candidacy-age-reason gives for the child's age on the determination date.
      const [person] = await this.persons.summaries(tx, [childPersonId]);
      const automatic = await ageReason(tx, this.defs, person?.birthDate, input.determinedOn);
      if (automatic) values.ebpReason = automatic;
      const [existing] = await tx.db
        .select()
        .from(planCandidacy)
        .where(and(eq(planCandidacy.planId, plan.id), eq(planCandidacy.childPersonId, childPersonId)));
      // If-Match names the child's candidacy version; increment 142: 0 when there was none.
      assertVersion(existing?.version ?? 0, expected, 'candidacy determination');
      if (existing) {
        const [saved] = await tx.db
          .update(planCandidacy)
          .set({ ...values, version: existing.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(planCandidacy.id, existing.id), eq(planCandidacy.version, existing.version)))
          .returning({ id: planCandidacy.id });
        if (!saved) throw new ConcurrencyConflictError('Someone else changed this candidacy. Reload it.');
      } else
        await tx.db.insert(planCandidacy).values({
          ...values,
          agencyId: actor.agencyId,
          caseId: plan.caseId,
          planId: plan.id,
          childPersonId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await tx.audit({
        action: 'casework.plan-candidacy-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        // Increment 151: the full determination, for the candidacy History (CJAMS History link).
        after: { planId: plan.id, versionNo: plan.versionNo, childPersonId, ...values },
      });
    });
  }

  private work(
    actor: ActorContext,
    planId: string,
    caps: readonly string[],
    draftOnly: boolean,
    fn: (tx: Tx, plan: ServicePlanRow) => Promise<void>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (draftOnly && plan.status !== 'draft' && plan.status !== 'returned')
        throw new InvalidTransitionError('This plan version is not open for changes.');
      await fn(tx, plan);
      return { id: planId };
    });
  }
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().trim().min(1).max(64);
const HeaderBody = z
  .object({
    name: z.string().trim().max(200),
    startOn: date,
    endOn: date,
    beneficiaryPersonIds: z.array(z.string().uuid()).min(1).max(30),
  })
  .partial()
  .strict();
type HeaderInput = z.infer<typeof HeaderBody>;
const ItemUpdateBody = z
  .object({
    text: z.string().trim().min(3).max(2000),
    code: code.nullable(),
    status: code,
    relatedNeeds: z.array(code).max(20),
    relatedStrengths: z.array(code).max(20),
    responsiblePersonId: z.string().uuid().nullable(),
    startOn: date.nullable(),
    endOn: date.nullable(),
    comments: z.string().trim().max(4000).nullable(),
  })
  .partial()
  .strict();
type ItemInput = z.infer<typeof ItemUpdateBody>;
const CandidacyBody = z.object({
  track: code,
  candidate: z.boolean(),
  determinedOn: date,
  criteria: z.array(code).max(20),
  ebpReferral: z.boolean(),
  ebpUtilization: code.nullable().optional(),
  ebpReason: code.nullable().optional(),
  familyFirstAttested: z.boolean(),
});
type CandidacyInput = z.infer<typeof CandidacyBody>;

/** The in-home service plan, CJAMS parity (increment 92). */
@Controller('casework')
export class ServicePlanDetailController {
  constructor(private readonly plans: ServicePlanDetailService) {}

  @Put('plans/:planId/header')
  @RequirePermission('casework.case.use', 'use')
  header(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(HeaderBody, b);
    return this.plans.header(a, planId, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Put('plans/:planId/items/:itemId')
  @RequirePermission('casework.case.use', 'use')
  item(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(ItemUpdateBody, b);
    return this.plans.item(a, planId, itemId, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Put('plans/:planId/candidacy/:childPersonId')
  @RequirePermission('casework.case.use', 'use')
  candidacy(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Param('childPersonId', ParseUUIDPipe) childPersonId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.candidacy(
      a,
      planId,
      childPersonId,
      parseBody(CandidacyBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
