import { healthPassport, livingArrangement, placement, removalEpisode } from '@ccwis/db';
import {
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  type OnModuleInit,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertCanRead, assertFamilyWorker, loadCase, members } from './casework.store.js';
import {
  OOH_FACT_SOURCES,
  type OohFact,
  type OohFactRegistry,
  type OohFactScope,
  type OohFactSource,
  providesAny,
} from './ooh-fact-port.js';
import { fieldError } from './removal.store.js';

const SUBJECT_TYPES = ['casework.placement', 'casework.living-arrangement'] as const;
type SubjectType = (typeof SUBJECT_TYPES)[number];

export const HealthPassportBody = z.object({
  childPersonId: z.string().uuid(),
  subjectType: z.enum(SUBJECT_TYPES),
  subjectId: z.string().uuid(),
  provided: z.enum(['yes', 'no']),
  providedOn: z.string().date(),
});
export type HealthPassportInput = z.infer<typeof HealthPassportBody>;

/** One answer, as the Health Passport grid shows it (CHILD'S PLACEMENT / PROVIDED? / DATE). */
export interface HealthPassportView {
  readonly id: string;
  readonly childPersonId: string;
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly provided: 'yes' | 'no';
  readonly providedOn: string;
  readonly recordedAt: string;
}

const view = (r: typeof healthPassport.$inferSelect): HealthPassportView => ({
  id: r.id,
  childPersonId: r.childPersonId,
  subjectType: r.subjectType as SubjectType,
  subjectId: r.subjectId,
  provided: r.provided as 'yes' | 'no',
  providedOn: r.providedOn,
  recordedAt: r.createdAt.toISOString(),
});

/**
 * Increment 229 (spec part B, B7 "Health Passport"): whether the child's health passport was given
 * to the caregiver of one of the child's placements or living arrangements on the case, and when.
 * The family worker of the open case records it; whoever may read the case reads it. Each answer
 * is a new row (newest first); none is deleted.
 */
@Injectable()
export class HealthPassports {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  list(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, caseId), actor, caps);
      const rows = await tx.db
        .select()
        .from(healthPassport)
        .where(eq(healthPassport.caseId, caseId))
        .orderBy(desc(healthPassport.providedOn), desc(healthPassport.createdAt));
      return rows.map(view);
    });
  }

  record(actor: ActorContext, caseId: string, input: HealthPassportInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const c = await loadCase(tx, caseId);
      assertFamilyWorker(c, actor.userId, caps);
      const child = (await members(tx, caseId)).find((m) => m.personId === input.childPersonId);
      if (!child?.roles.includes('child'))
        throw fieldError('childPersonId', 'NOT_A_CHILD', 'Choose a child who is a member of this case.');
      await this.assertSubject(tx, caseId, input);
      const today = await this.calendar.today(tx);
      if (input.providedOn > today)
        throw fieldError('providedOn', 'IN_FUTURE', 'The date cannot be in the future.');
      const [row] = await tx.db
        .insert(healthPassport)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          provided: input.provided,
          providedOn: input.providedOn,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await tx.audit({
        action: 'casework.health-passport-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { passportId: row.id, subjectType: input.subjectType, provided: input.provided },
      });
      return view(row);
    });
  }

  /** The placement or living arrangement must be the child's, on this case. */
  private async assertSubject(tx: Tx, caseId: string, input: HealthPassportInput): Promise<void> {
    const refuse = () =>
      fieldError(
        'subjectId',
        'NOT_THE_CHILDS',
        'Choose a placement or living arrangement of this child on this case.',
      );
    if (input.subjectType === 'casework.placement') {
      const [p] = await tx.db
        .select({ child: removalEpisode.childPersonId })
        .from(placement)
        .innerJoin(removalEpisode, eq(removalEpisode.id, placement.episodeId))
        .where(and(eq(placement.id, input.subjectId), eq(placement.caseId, caseId)));
      if (p?.child !== input.childPersonId) throw refuse();
      return;
    }
    const [a] = await tx.db
      .select({ child: livingArrangement.childPersonId, episodeId: livingArrangement.episodeId })
      .from(livingArrangement)
      .where(and(eq(livingArrangement.id, input.subjectId), eq(livingArrangement.caseId, caseId)));
    if (!a) throw refuse();
    let child = a.child;
    if (!child && a.episodeId) {
      const [e] = await tx.db
        .select({ child: removalEpisode.childPersonId })
        .from(removalEpisode)
        .where(eq(removalEpisode.id, a.episodeId));
      child = e?.child ?? null;
    }
    if (child !== input.childPersonId) throw refuse();
  }
}

/**
 * Increment 229: tells 233's out-of-home checklists the health passport was given
 * (`health.passport`, about the child, on the date given), for answers "Yes" on a placement or
 * living arrangement of the case.
 */
@Injectable()
export class HealthPassportFacts implements OohFactSource, OnModuleInit {
  readonly key = 'health-passport';
  readonly provides = providesAny(['health.passport']);

  constructor(@Inject(OOH_FACT_SOURCES) private readonly registry: OohFactRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const rows = await tx.db
      .select()
      .from(healthPassport)
      .where(
        and(
          eq(healthPassport.caseId, scope.caseId),
          inArray(healthPassport.childPersonId, [...scope.childPersonIds]),
          eq(healthPassport.provided, 'yes'),
        ),
      );
    return rows.map((r) => ({
      fact: 'health.passport',
      childPersonId: r.childPersonId,
      on: r.providedOn,
      label: 'Health passport given to the caregiver',
      recordId: r.id,
    }));
  }
}

@Controller('casework')
export class HealthPassportController {
  constructor(private readonly passports: HealthPassports) {}

  @Get('cases/:id/health-passports')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.passports.list(a, id, capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/health-passports')
  @RequirePermission('casework.case.use', 'use')
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.passports.record(a, id, parseBody(HealthPassportBody, b), capabilitiesOf(p.permissions));
  }
}
