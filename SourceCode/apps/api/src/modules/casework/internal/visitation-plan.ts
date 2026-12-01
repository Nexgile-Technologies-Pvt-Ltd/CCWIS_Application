import { ConcurrencyConflictError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { visitationPlan } from '@ccwis/db';
import {
  Body,
  Controller,
  Headers,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';
import { activeRemovals } from './removal.store.js';

/** Product-default tables (packages/model/src/defaults/visitation.ts). */
export const VISITATION_PLAN_REQUIRED_TABLE = 'casework.visitation-plan-required';
export const VISITATION_PLAN_FIELDS_TABLE = 'casework.visitation-plan-fields';

/** The case's visitation plans, by established date. */
export function visitationPlansOf(tx: Tx, caseId: string) {
  return tx.db
    .select()
    .from(visitationPlan)
    .where(and(eq(visitationPlan.caseId, caseId), isNull(visitationPlan.deletedAt)))
    .orderBy(asc(visitationPlan.establishedOn));
}

/**
 * Increment 237 (OOH-39): the children in out-of-home care on the case (an approved removal, or one
 * whose exit waits for approval) who have no visitation plan, with the configured message
 * (casework.visitation-plan-required). 233's first-60-days list and 244's rail read this too.
 */
export async function childrenNeedingVisitationPlan(
  tx: Tx,
  defs: Pick<DefinitionReader, 'decide'>,
  caseId: string,
): Promise<{ personId: string; message: string }[]> {
  const inCare = [
    ...new Set(
      (await activeRemovals(tx, caseId)).filter((r) => r.status !== 'submitted').map((r) => r.childPersonId),
    ),
  ];
  if (inCare.length === 0) return [];
  const out = (await defs.decide(tx, VISITATION_PLAN_REQUIRED_TABLE, { inCare: true })).outputs[0];
  if (out?.['required'] !== true) return [];
  const planned = new Set((await visitationPlansOf(tx, caseId)).map((p) => p.childPersonId));
  const message = String(out['message'] ?? '');
  return inCare.filter((id) => !planned.has(id)).map((personId) => ({ personId, message }));
}

/**
 * The visitation plan (increment 95; increment 237: every B12 field). The family worker records the
 * child (Client), Established Date* and End Date, Person Involved, Court Ordered? and No visits
 * allowed?, Conditions with Comments, Frequency, Visit Duration with Explain, Locations, child and
 * visitor transportation each with Explain, and Explain Visit Plan. Audited.
 */
@Injectable()
export class VisitationPlanService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  add(actor: ActorContext, caseId: string, input: VisitationInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const values = await this.check(tx, caseId, actor, caps, input);
      const [row] = await tx.db
        .insert(visitationPlan)
        .values({
          ...values,
          agencyId: actor.agencyId,
          caseId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: visitationPlan.id });
      await this.audit(tx, caseId, 'casework.visitation-plan-added', { id: row!.id, ...input });
      return { id: row!.id };
    });
  }

  update(
    actor: ActorContext,
    caseId: string,
    id: string,
    input: VisitationInput,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select()
        .from(visitationPlan)
        .where(
          and(eq(visitationPlan.id, id), eq(visitationPlan.caseId, caseId), isNull(visitationPlan.deletedAt)),
        );
      if (!row) throw new NotFoundError('Visitation plan not found');
      assertVersion(row.version, expectedVersion, 'visitation plan'); // Increment 132 (F4 phase 1).
      const values = await this.check(tx, caseId, actor, caps, input);
      const [saved] = await tx.db
        .update(visitationPlan)
        .set({ ...values, version: row.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(visitationPlan.id, id), eq(visitationPlan.version, row.version)))
        .returning({ id: visitationPlan.id });
      if (!saved) throw new ConcurrencyConflictError('Someone else changed this visitation plan. Reload it.');
      await this.audit(tx, caseId, 'casework.visitation-plan-updated', { id, ...input });
      return { id };
    });
  }

  private async check(
    tx: Tx,
    caseId: string,
    actor: ActorContext,
    caps: readonly string[],
    input: VisitationInput,
  ) {
    const row = await loadCase(tx, caseId);
    assertFamilyWorker(row, actor.userId, caps);
    if (row.status !== 'open') fail('caseId', 'The case is not open.');
    await assertCodes(tx, this.codes, [
      { field: 'frequency', table: 'visit-frequency', value: input.frequency ?? null },
      { field: 'courtOrdered', table: 'visit-court-ordered', value: input.courtOrdered ?? null },
      { field: 'conditions', table: 'visit-conditions', value: input.conditions ?? null },
      { field: 'duration', table: 'visit-duration', value: input.duration ?? null },
      { field: 'locations', table: 'visit-location', value: input.locations ?? [] },
      { field: 'childTransport', table: 'visit-transportation', value: input.childTransport ?? null },
      { field: 'parentTransport', table: 'visit-transportation', value: input.parentTransport ?? null },
    ]);
    const people = await members(tx, caseId);
    const child = people.find((m) => m.personId === input.childPersonId);
    if (!child?.roles.includes('child')) fail('childPersonId', 'Choose a child on the case.');
    const involved = input.personIds ?? [];
    if (involved.some((id) => id === input.childPersonId || !people.some((m) => m.personId === id)))
      fail('personIds', 'Choose the people involved from the others on the case.');
    if (!input.visitor && involved.length === 0)
      fail('personIds', 'Choose at least one person involved in the visits.');
    if (input.endOn && input.endOn < input.establishedOn)
      fail('endOn', 'The end date cannot be before the date the plan was established.');
    const rule = (
      await this.defs.decide(tx, VISITATION_PLAN_FIELDS_TABLE, {
        courtOrdered: input.courtOrdered ?? null,
        noVisits: input.noVisits ?? false,
      })
    ).outputs[0];
    if (rule?.['noVisitsForced'] === true && !input.noVisits)
      fail('noVisits', 'The court ordered no visits: tick "No visits allowed?".');
    if (rule?.['frequency'] === true && !input.frequency)
      fail('frequency', 'Choose the frequency of the visits.');
    if (rule?.['explanation'] === true && !input.details?.trim())
      fail('details', 'Explain the visit plan when no visits are allowed.');
    const noVisits = input.noVisits ?? false;
    // No visits allowed: the plan keeps no schedule, place or transport.
    return {
      childPersonId: input.childPersonId,
      visitor: input.visitor ?? null,
      personIds: involved,
      courtOrdered: input.courtOrdered ?? null,
      noVisits,
      conditions: noVisits ? null : (input.conditions ?? null),
      conditionsExplanation: noVisits ? null : (input.conditionsExplanation ?? null),
      supervised: noVisits
        ? false
        : input.conditions
          ? input.conditions === 'supervised'
          : (input.supervised ?? false),
      frequency: noVisits ? null : (input.frequency ?? null),
      duration: noVisits ? null : (input.duration ?? null),
      scheduleExplanation: noVisits ? null : (input.scheduleExplanation ?? null),
      location: noVisits ? null : (input.location ?? null),
      locations: noVisits ? [] : [...new Set(input.locations ?? [])],
      childTransport: noVisits ? null : (input.childTransport ?? null),
      childTransportExplanation: noVisits ? null : (input.childTransportExplanation ?? null),
      parentTransport: noVisits ? null : (input.parentTransport ?? null),
      parentTransportExplanation: noVisits ? null : (input.parentTransportExplanation ?? null),
      establishedOn: input.establishedOn,
      endOn: input.endOn ?? null,
      details: input.details ?? null,
    };
  }

  private audit(tx: Tx, caseId: string, action: string, after: unknown) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}

function fail(field: string, message: string): never {
  throw new ValidationError(message, [{ field, code: 'INVALID', message }]);
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().trim().min(1).max(64);
const text = (max: number) => z.string().trim().max(max).nullable().optional();
export const VisitationBody = z.object({
  childPersonId: z.string().uuid(),
  /** Increment 95's free-text visitor; Person Involved replaces it (237). */
  visitor: z.string().trim().min(2).max(200).nullable().optional(),
  personIds: z.array(z.string().uuid()).max(30).optional(),
  courtOrdered: code.nullable().optional(),
  noVisits: z.boolean().optional(),
  conditions: code.nullable().optional(),
  conditionsExplanation: text(2000),
  frequency: code.nullable().optional(),
  duration: code.nullable().optional(),
  scheduleExplanation: text(2000),
  location: text(500),
  locations: z.array(code).max(10).optional(),
  childTransport: code.nullable().optional(),
  childTransportExplanation: text(2000),
  parentTransport: code.nullable().optional(),
  parentTransportExplanation: text(2000),
  supervised: z.boolean().optional(),
  establishedOn: date,
  endOn: date.nullable().optional(),
  details: text(4000),
});
export type VisitationInput = z.infer<typeof VisitationBody>;

/** Visitation plans (increment 95; moved here and widened to B12 in increment 237). */
@Controller('casework')
export class VisitationPlanController {
  constructor(private readonly service: VisitationPlanService) {}

  @Post('cases/:id/visitation-plans')
  @RequirePermission('casework.case.use', 'use')
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.add(a, id, parseBody(VisitationBody, b), capabilitiesOf(p.permissions));
  }

  @Put('cases/:id/visitation-plans/:planId')
  @RequirePermission('casework.case.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.update(
      a,
      id,
      planId,
      parseBody(VisitationBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }
}
