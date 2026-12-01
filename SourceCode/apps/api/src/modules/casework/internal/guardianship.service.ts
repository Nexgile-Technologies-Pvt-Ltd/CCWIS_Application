import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { guardianship, livingArrangement, permanencyPlan, serviceLog } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { type CaseworkCheck, PERMANENCY_GOAL_TABLE, SERVICE_CASE_RECORD } from '../casework.api.js';
import { hasGoalFamily } from './adoption-planning.js';
import { assertFamilyWorker, loadCase } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { guardianPlacement, monthsBetween } from './guardianship-placement.js';
import { RemovalService } from './removal.service.js';
import { activeRemovals, fieldError } from './removal.store.js';

type GuardianshipRow = typeof guardianship.$inferSelect;
const WORKFLOW = 'casework.guardianship';
const REQUIREMENTS = 'casework.guardianship-requirements';

export interface GuardianshipDetails {
  readonly guardianProviderId?: string | null | undefined;
  readonly applicationOn?: string | null | undefined;
  readonly homeStudyOn?: string | null | undefined;
  readonly disclosureOn?: string | null | undefined;
  readonly maritalStatus?: string | null | undefined;
  readonly relationship?: readonly string[] | undefined;
  readonly jurisdiction?: string | null | undefined;
}

const check = (key: string, label: string, met: boolean, detail: string): CaseworkCheck => ({
  key,
  label,
  met,
  detail,
});

/**
 * Guardianship by a relative from foster care (reference GAP flow, FD 06; increment 43). The family
 * worker records the relative's home, the signed application, the suitability report and the
 * disclosure checklist; finalising checks the time with the relative, the permanency goal, the
 * court's order and the child's age at it, and can send the exit from care (reason guardianship).
 */
@Injectable()
export class GuardianshipService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly court: CourtLink,
    private readonly removals: RemovalService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** A value of `casework.guardianship-requirements` (increment 270: the closing checklist reads it too). */
  async requirement(tx: Tx, key: string): Promise<number> {
    return Number(
      (await this.defs.decide(tx, REQUIREMENTS, { requirement: key })).outputs[0]?.['value'] ?? 0,
    );
  }

  start(actor: ActorContext, caseId: string, childPersonId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      const open = (await this.list(tx, caseId)).some(
        (g) => g.childPersonId === childPersonId && g.status === 'planning',
      );
      if (open) throw new InvalidTransitionError('This child already has a guardianship in planning.');
      if (!(await activeRemovals(tx, caseId)).some((r) => r.childPersonId === childPersonId))
        throw new InvalidTransitionError('Guardianship assistance is for a child in foster care.');
      // Increment 265 (GAP1-45): guardianship planning follows an approved guardianship plan.
      if (!(await hasGoalFamily(tx, this.defs, caseId, childPersonId, 'guardianship')))
        throw new InvalidTransitionError(
          'The child needs an approved permanency plan with guardianship as a goal.',
        );
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(guardianship)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, caseId, 'casework.guardianship-started', { guardianshipId: row?.id });
      return row;
    });
  }

  saveDetails(
    actor: ActorContext,
    id: string,
    input: GuardianshipDetails,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'guardianship');
      if (input.guardianProviderId) await this.providers.get(tx, input.guardianProviderId);
      await assertCodes(tx, this.codes, [
        { field: 'maritalStatus', table: 'adoptive-marital-status', value: input.maritalStatus ?? null },
        { field: 'relationship', table: 'adoptive-relationship', value: [...(input.relationship ?? [])] },
        { field: 'jurisdiction', table: 'adoption-jurisdiction', value: input.jurisdiction ?? null },
      ]);
      const today = await this.calendar.today(tx);
      for (const field of ['applicationOn', 'homeStudyOn', 'disclosureOn'] as const)
        if ((input[field] ?? '') > today)
          throw fieldError(field, 'IN_FUTURE', 'A date cannot be in the future.');
      const updated = await this.save(tx, row, {
        guardianProviderId: input.guardianProviderId ?? null,
        applicationOn: input.applicationOn ?? null,
        homeStudyOn: input.homeStudyOn ?? null,
        disclosureOn: input.disclosureOn ?? null,
        maritalStatus: input.maritalStatus ?? null,
        relationship: [...new Set(input.relationship ?? [])],
        jurisdiction: input.jurisdiction ?? null,
      });
      await this.audit(tx, row.caseId, 'casework.guardianship-saved', { guardianshipId: id });
      return updated;
    });
  }

  /** The finalisation prerequisites (FD 06 eligibility and judicial approval). */
  async checks(tx: Tx, row: GuardianshipRow): Promise<CaseworkCheck[]> {
    const months = await this.requirement(tx, 'months-with-relative');
    const maxAge = await this.requirement(tx, 'max-age-at-order');
    // Increment 270 (Q6): the guardian's placement, current or ended (the closing checklist, which
    // grants the guardianship, needs the placement ended first).
    const placement = await guardianPlacement(tx, row);
    const withGuardian = placement?.startAt ?? null;
    const monthsIn = placement ? monthsBetween(placement.startAt, placement.endAt ?? tx.now) : 0;
    const goal = await tx.db
      .select({ primary: permanencyPlan.primaryGoal, concurrent: permanencyPlan.concurrentGoal })
      .from(permanencyPlan)
      .where(
        and(
          eq(permanencyPlan.caseId, row.caseId),
          eq(permanencyPlan.childPersonId, row.childPersonId),
          eq(permanencyPlan.status, 'approved'),
        ),
      );
    // Increment 178: a goal of the guardianship family (`casework.permanency-goal`), relative or not.
    const family = async (g: string | null) =>
      g ? (await this.defs.decide(tx, PERMANENCY_GOAL_TABLE, { goal: g })).outputs[0]?.['family'] : null;
    let guardianshipGoal = false;
    for (const g of goal)
      if ((await family(g.primary)) === 'guardianship' || (await family(g.concurrent)) === 'guardianship')
        guardianshipGoal = true;
    // Increment 178 (S-GAP r77-87): the application and disclosure approved by the supervisor.
    const appApproval = (await this.requirement(tx, 'application-approval')) === 1;
    const discApproval = (await this.requirement(tx, 'disclosure-approval')) === 1;
    const application = appApproval ? row.applicationStatus === 'approved' : Boolean(row.applicationOn);
    const disclosure = discApproval ? row.disclosureStatus === 'approved' : Boolean(row.disclosureOn);
    const order = (await this.court.ordersForChild(tx, row.caseId, row.childPersonId)).find(
      (o) => o.type === 'guardianship-granted',
    );
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const ageAtOrder = order && child?.birthDate ? ageOn(child.birthDate, order.orderedOn) : null;
    return [
      check(
        'placed-with-relative',
        `Placed with the guardian for at least ${months} months`,
        monthsIn >= months,
        withGuardian ? `${monthsIn} months so far` : 'Not placed with the guardian',
      ),
      check(
        'guardianship-goal',
        'Approved permanency plan with guardianship as a goal',
        guardianshipGoal,
        goal.length ? 'Approved plan' : 'No approved plan',
      ),
      check(
        'application',
        appApproval
          ? 'GAP application approved by the supervisor'
          : "The relative's signed application received",
        application,
        appApproval ? row.applicationStatus : (row.applicationOn ?? 'Missing'),
      ),
      // Increment 270 (GAP2-19): the closing checklist's home study tick, or the recorded date.
      check(
        'suitability',
        'Suitability report and home study completed',
        row.homeStudyConfirmed || Boolean(row.homeStudyOn),
        row.homeStudyOn ?? (row.homeStudyConfirmed ? 'Ticked on the closing checklist' : 'Missing'),
      ),
      check(
        'disclosure',
        discApproval ? 'Disclosure checklist approved by the supervisor' : 'Disclosure checklist completed',
        disclosure,
        discApproval ? row.disclosureStatus : (row.disclosureOn ?? 'Missing'),
      ),
      check(
        'court-order',
        'Order of custody and guardianship recorded in Court',
        Boolean(order),
        order?.orderedOn ?? 'Missing',
      ),
      check(
        'under-age',
        `Under ${maxAge} when the court granted guardianship`,
        ageAtOrder !== null && ageAtOrder < maxAge,
        ageAtOrder === null ? 'No order or date of birth yet' : `Age ${ageAtOrder}`,
      ),
    ];
  }

  /** Withdraws the plan (increment 270, Q6: saving the closing checklist is what finalises). */
  transition(
    actor: ActorContext,
    id: string,
    action: 'withdraw',
    reason: string | undefined,
    caps: readonly string[],
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, action, { userId: actor.userId, roles: caps });
      if (!reason?.trim()) throw fieldError('reason', 'REQUIRED', 'Say why the plan is withdrawn.');
      const updated = await this.save(tx, row, { status: next.to, withdrawnReason: reason.trim() });
      await this.audit(tx, row.caseId, `casework.guardianship-${next.to}`, { guardianshipId: id, reason });
      return updated;
    });
  }

  /**
   * Increment 270 (Q6; GAP3-9): saving the closing checklist grants the guardianship, in the saving
   * transaction. The guards of the former "Finalise the guardianship" action are all kept (six
   * months with the guardian, the guardianship goal, the approved application and disclosure, the
   * home study, the order of custody and guardianship and the child under 18 at it), and so are its
   * effects: the child's living arrangements and service logs end, and a removal still in care is
   * sent for its exit (reason guardianship), as `casework.guardianship-requirements` says.
   */
  async finaliseIn(tx: Tx, row: GuardianshipRow, caseNumber: string, caps: readonly string[]) {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, row.workflowVersion);
    const checks = await this.checks(tx, row);
    const unmet = checks.filter((c) => !c.met);
    if (unmet.length)
      throw new ValidationError(
        'The guardianship cannot be granted yet.',
        unmet.map((c) => ({ field: c.key, code: 'NOT_MET', message: `${c.label}: ${c.detail}` })),
      );
    const next = planTransition(
      definition,
      row.status,
      'finalise',
      { userId: tx.actor.userId, roles: caps },
      (g) => Boolean(checks.find((c) => c.key === g)?.met),
    );
    const order = checks.find((c) => c.key === 'court-order')?.detail ?? null;
    const updated = await this.save(tx, row, { status: next.to, finalisedOn: order });
    await this.audit(tx, row.caseId, `casework.guardianship-${next.to}`, { guardianshipId: row.id });
    // Increment 178 (FD 06 ¶71): the order of custody and guardianship ends the child's living
    // arrangements and service logs, then the removal (with its placement), as configured.
    await this.endOnFinalisation(tx, row, order);
    if ((await this.requirement(tx, 'finalisation-ends-removal')) === 1) {
      const removal = (await activeRemovals(tx, row.caseId)).find(
        (r) => r.childPersonId === row.childPersonId && r.status === 'in-care',
      );
      if (removal)
        await this.removals.requestExitIn(
          tx,
          removal,
          caseNumber,
          { exitAt: tx.now.toISOString(), exitReason: 'guardianship', note: 'Guardianship granted.' },
          caps,
        );
    }
    return updated;
  }

  private async endOnFinalisation(tx: Tx, row: GuardianshipRow, orderedOn: string | null): Promise<void> {
    const endOn =
      orderedOn && /^\d{4}-\d{2}-\d{2}$/.test(orderedOn) ? orderedOn : await this.calendar.today(tx);
    if ((await this.requirement(tx, 'finalisation-ends-living-arrangements')) === 1)
      await tx.db
        .update(livingArrangement)
        .set({ endAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
        .where(
          and(
            eq(livingArrangement.caseId, row.caseId),
            eq(livingArrangement.childPersonId, row.childPersonId),
            isNull(livingArrangement.endAt),
          ),
        );
    if ((await this.requirement(tx, 'finalisation-ends-service-logs')) === 1) {
      const logs = await tx.db
        .select({ id: serviceLog.id, personIds: serviceLog.personIds })
        .from(serviceLog)
        .where(
          and(eq(serviceLog.caseId, row.caseId), isNull(serviceLog.actualEnd), isNull(serviceLog.deletedAt)),
        );
      for (const l of logs.filter((x) => x.personIds.length === 0 || x.personIds.includes(row.childPersonId)))
        await tx.db
          .update(serviceLog)
          .set({ actualEnd: endOn, updatedBy: tx.actor.userId, updatedAt: tx.now })
          .where(eq(serviceLog.id, l.id));
    }
  }

  list(tx: Tx, caseId: string) {
    return tx.db
      .select()
      .from(guardianship)
      .where(eq(guardianship.caseId, caseId))
      .orderBy(desc(guardianship.createdAt));
  }

  private async save(tx: Tx, current: GuardianshipRow, changes: Partial<GuardianshipRow>) {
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
    fn: (tx: Tx, row: GuardianshipRow, caseNumber: string) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, id));
      if (!row) throw new NotFoundError('Guardianship not found');
      const c = await loadCase(tx, row.caseId);
      assertFamilyWorker(c, actor.userId, caps);
      if (row.status !== 'planning')
        throw new InvalidTransitionError('This guardianship is no longer in planning.');
      return fn(tx, row, c.caseNumber);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
