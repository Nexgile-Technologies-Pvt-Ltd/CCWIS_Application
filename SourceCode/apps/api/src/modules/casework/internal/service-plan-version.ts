import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { servicePlan } from '@ccwis/db';
import { Controller, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, loadPlan, members } from './casework.store.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Increment 151 (CJAMS Add Service Plan, v3 25m48s–28m20s, and Version generation filters,
 * 32m30s): a version names the plan (the first one must), its own start and end dates and the
 * persons benefiting from it. All but the name are required on every version.
 */
export const VersionBody = z
  .object({
    name: z.string().trim().max(200).optional(),
    startOn: date,
    endOn: date,
    beneficiaryPersonIds: z.array(z.string().uuid()).min(1).max(30),
    /**
     * Increment 236 (B12 plans grid): the plan the new version belongs to (Create New Service Plan
     * Version), or `newPlan` for another plan on the case (ADD SERVICE PLAN, which needs the name).
     * With neither, the version continues the case's latest plan (as before 236).
     */
    seriesId: z.string().uuid().optional(),
    newPlan: z.boolean().optional(),
    /** Increment 236 (Version generation filters): Restricted / UnRestricted. */
    restricted: z.boolean().optional(),
  })
  .strict();
export type VersionInput = z.infer<typeof VersionBody>;

/** The CJAMS validation texts (v3 28m20s). */
export const PLAN_NAME_REQUIRED = 'Please enter Service Plan Name (Format: Last Name Family Service Plan)';

function fail(field: string, code: string, message: string): never {
  throw new ValidationError(message, [{ field, code, message }]);
}

/** The name, the period and the persons benefiting of a plan version. */
export async function assertVersionFields(
  tx: Tx,
  caseId: string,
  input: {
    readonly name?: string | null | undefined;
    readonly startOn?: string | null | undefined;
    readonly endOn?: string | null | undefined;
    readonly beneficiaryPersonIds?: readonly string[] | undefined;
  },
): Promise<void> {
  if (input.name !== undefined && !input.name?.trim()) fail('name', 'REQUIRED', PLAN_NAME_REQUIRED);
  if (input.startOn && input.endOn && input.endOn < input.startOn)
    fail('endOn', 'BEFORE_START', 'The end date cannot be before the start date.');
  if (input.beneficiaryPersonIds) {
    const onCase = new Set((await members(tx, caseId)).map((m) => m.personId));
    if (input.beneficiaryPersonIds.some((id) => !onCase.has(id)))
      fail('beneficiaryPersonIds', 'NOT_A_MEMBER', 'Choose persons benefiting who are on the case.');
  }
}

/**
 * Increment 151 (CJAMS Service Plan Versions grid, v3 32m48s: the trash icon on a Draft version):
 * the family worker deletes a draft version that was never sent. The row is kept, marked deleted,
 * and its number is not reused.
 */
@Injectable()
export class ServicePlanVersionService {
  constructor(private readonly uow: UnitOfWork) {}

  remove(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      assertFamilyWorker(await loadCase(tx, plan.caseId), actor.userId, caps);
      if (plan.status !== 'draft' || plan.submittedAt)
        throw new InvalidTransitionError('Only a draft version that was never sent can be deleted.');
      await tx.db
        .update(servicePlan)
        .set({ deletedAt: tx.now, version: plan.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(servicePlan.id, plan.id), eq(servicePlan.version, plan.version)));
      await tx.audit({
        action: 'casework.plan-version-deleted',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, versionNo: plan.versionNo },
      });
      return { id: plan.id };
    });
  }
}

/** Increment 151: deleting a draft plan version. */
@Controller('casework')
export class ServicePlanVersionController {
  constructor(private readonly versions: ServicePlanVersionService) {}

  @Post('plans/:planId/remove')
  @RequirePermission('casework.case.use', 'use')
  remove(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.versions.remove(a, planId, capabilitiesOf(p.permissions));
  }
}
