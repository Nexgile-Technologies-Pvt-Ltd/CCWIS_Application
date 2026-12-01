import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
} from '@ccwis/contracts';
import { payment, paymentRun, placementValidation } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertNotSealedCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { IVE_FUNDING, type IveFunding } from '../../eligibility/eligibility.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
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
import { FINANCE_RECORD, FINANCE_TABLES, PAYMENT_RUN_WORKFLOW } from '../finance.api.js';
import { RunParts } from './run-parts.js';
import { localDate, monthBounds, servicePeriod } from './months.js';

type ValidationRow = typeof placementValidation.$inferSelect;
type RunRow = typeof paymentRun.$inferSelect;

/**
 * Foster care maintenance (model2.json `maintenance-payment`, FD 14; increment 14): monthly
 * placement validation rows, validation against the rules on the server, the payment run from
 * validated months with board rates and the IV-E funding source, and fiscal supervisor approval.
 */
const RUN_LABEL: Record<string, string> = {
  maintenance: 'Maintenance',
  subsidy: 'Subsidy',
  vendor: 'Vendor',
  ancillary: 'Ancillary',
};

@Injectable()
export class FinanceService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(IVE_FUNDING) private readonly funding: IveFunding,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly parts: RunParts,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['finance.payment-run'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  /** One pending validation row per placement for the month (idempotent; FD 14 monthly batch). */
  generate(actor: ActorContext, month: string) {
    return this.uow.run(actor, async (tx) => {
      const tz = await this.calendar.timeZone(tx);
      const { first, last } = monthBounds(month);
      const from = new Date(`${first}T00:00:00Z`);
      const to = new Date(Date.parse(`${last}T00:00:00Z`) + 2 * 86_400_000);
      let created = 0;
      for (const p of await this.cases.placementsOverlapping(tx, new Date(from.getTime() - 86_400_000), to)) {
        const period = servicePeriod(
          month,
          localDate(p.startAt, tz),
          p.endAt ? localDate(p.endAt, tz) : null,
        );
        if (!period) continue;
        const rows = await tx.db
          .insert(placementValidation)
          .values({
            agencyId: actor.agencyId,
            caseId: p.caseId,
            placementId: p.placementId,
            removalEpisodeId: p.removalId,
            childPersonId: p.childPersonId,
            providerRefId: p.providerId,
            periodMonth: first,
            serviceFrom: period.from,
            serviceTo: period.to,
            days: period.days,
            status: 'pending',
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .onConflictDoNothing()
          .returning({ id: placementValidation.id });
        created += rows.length;
      }
      await tx.audit({
        action: 'finance.validations-generated',
        entityType: FINANCE_RECORD,
        entityId: actor.agencyId,
        after: { month, created },
      });
      return { month, created };
    });
  }

  /** The family worker or case supervisor validates a month; the rules run on the server. */
  validate(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.validation(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      if (
        !caps.includes('finance.validation.use') ||
        ![ctx.familyWorkerId, ctx.supervisorId].includes(actor.userId)
      )
        throw new ForbiddenError(
          'Only the family worker or supervisor of the case validates its placements.',
        );
      assertNotSealedCase(ctx);
      if (row.status === 'validated') throw new InvalidTransitionError('This month is already validated.');
      const { exceptions } = await this.rate(tx, row);
      const [updated] = await tx.db
        .update(placementValidation)
        .set({
          status: exceptions.length ? 'exception' : 'validated',
          exceptions: exceptions.length ? exceptions : null,
          validatedBy: actor.userId,
          validatedAt: tx.now,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(placementValidation.id, id), eq(placementValidation.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this validation. Reload it.');
      await tx.audit({
        action: 'finance.placement-validated',
        entityType: FINANCE_RECORD,
        entityId: id,
        after: { status: updated.status, exceptions },
      });
      return updated;
    });
  }

  /** A draft run from the month's validated rows not already in another run. */
  createRun(
    actor: ActorContext,
    month: string,
    type: 'maintenance' | 'subsidy' | 'vendor' | 'ancillary' = 'maintenance',
  ) {
    return this.uow.run(actor, async (tx) => {
      const { first } = monthBounds(month);
      const { definition, version } = await this.defs.currentWorkflow(tx, PAYMENT_RUN_WORKFLOW);
      const open = await tx.db
        .select({ id: paymentRun.id })
        .from(paymentRun)
        .where(
          and(
            eq(paymentRun.periodMonth, first),
            eq(paymentRun.type, type),
            inArray(paymentRun.status, ['draft', 'submitted', 'returned']),
          ),
        );
      if (open.length) throw new InvalidTransitionError('A run for this month is already in progress.');
      const [run] = await tx.db
        .insert(paymentRun)
        .values({
          agencyId: actor.agencyId,
          periodMonth: first,
          type,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!run) throw new Error('Insert returned nothing');
      if (type !== 'maintenance') {
        // Increment 273: approved subsidy rate periods (ADR-014); increment 46: approved
        // payments against purchase authorizations; increment 47: approved ancillary payments.
        const built = await this.parts.build(tx, run.id, type, month);
        if (type === 'ancillary') await this.parts.assertProvidersPayable(tx, run.id);
        // Increment 60: shortfalls become receivables; open receivables are offset.
        const ar =
          type === 'ancillary'
            ? await this.parts.receivablesFor(tx, run.id)
            : { offsetCents: 0, receivableCents: 0 };
        const saved = await this.saveRun(tx, run, {
          paymentCount: built.count,
          totalCents: built.total + ar.receivableCents - ar.offsetCents,
          // Increment 273: the subsidy run's Title IV-E share (Q8).
          iveCents: built.ive ?? 0,
          ...ar,
        });
        await tx.audit({
          action: 'finance.run-created',
          entityType: FINANCE_RECORD,
          entityId: run.id,
          after: {
            month,
            type,
            count: built.count,
            total: built.total,
            ...(built.ive !== undefined ? { ive: built.ive } : {}),
            ...(built.skipped ? { skipped: built.skipped } : {}),
          },
        });
        return saved;
      }
      const paid = await tx.db
        .select({ validationId: payment.validationId })
        .from(payment)
        .innerJoin(paymentRun, eq(paymentRun.id, payment.runId))
        .where(ne(paymentRun.status, 'cancelled'));
      const done = new Set(paid.map((p) => p.validationId));
      const rows = await tx.db
        .select()
        .from(placementValidation)
        .where(and(eq(placementValidation.periodMonth, first), eq(placementValidation.status, 'validated')));
      let total = 0;
      let ive = 0;
      let count = 0;
      for (const row of rows.filter((r) => !done.has(r.id))) {
        const { dailyRateCents, rateRef } = await this.rate(tx, row);
        // Increment 188 (IVE-FC-33): the service month's claimability.
        const fundingSource = await this.funding.fundingFor(tx, row.removalEpisodeId, row.periodMonth);
        const amountCents = dailyRateCents * row.days;
        await tx.db.insert(payment).values({
          agencyId: actor.agencyId,
          runId: run.id,
          validationId: row.id,
          caseId: row.caseId,
          childPersonId: row.childPersonId,
          providerRefId: row.providerRefId,
          serviceFrom: row.serviceFrom,
          serviceTo: row.serviceTo,
          days: row.days,
          dailyRateCents,
          amountCents,
          fundingSource,
          rateRef,
          status: 'draft',
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
        total += amountCents;
        if (fundingSource === 'title-iv-e') ive += amountCents;
        count += 1;
      }
      await this.parts.numberMaintenance(tx, run.id);
      // Increment 59 (Q48-2): approved adjustments of earlier maintenance payments.
      const adjusted = await this.parts.maintenanceAdjustments(tx, run.id);
      count += adjusted.count;
      total += adjusted.total;
      ive += adjusted.ive;
      await this.parts.assertProvidersPayable(tx, run.id);
      // Increment 60 (Q48-1): shortfalls become receivables; open receivables are offset.
      const ar = await this.parts.receivablesFor(tx, run.id);
      total += ar.receivableCents - ar.offsetCents;
      const updated = await this.saveRun(tx, run, {
        paymentCount: count,
        totalCents: total,
        iveCents: ive,
        ...ar,
      });
      await tx.audit({
        action: 'finance.run-created',
        entityType: FINANCE_RECORD,
        entityId: run.id,
        after: { month, count, total },
      });
      return updated;
    });
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.run(tx, id);
      const definition = await this.defs.workflowAt(tx, PAYMENT_RUN_WORKFLOW, run.workflowVersion);
      const next = planTransition(
        definition,
        run.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => (g === 'has-payments' ? run.paymentCount > 0 : false),
      );
      const updated = await this.saveRun(tx, run, { status: next.to, submittedBy: actor.userId });
      await this.approvals.submit(tx, {
        subjectType: FINANCE_RECORD,
        subjectId: id,
        recordType: FINANCE_RECORD,
        recordId: id,
        kind: 'finance.payment-run',
        title: `${RUN_LABEL[run.type] ?? 'Maintenance'} run · ${run.periodMonth.slice(0, 7)}`,
        summary: `${run.paymentCount} payments, ${(run.totalCents / 100).toFixed(2)}`,
        dueAt: addHours(tx.now, 48),
      });
      await tx.audit({
        action: 'finance.run-submitted',
        entityType: FINANCE_RECORD,
        entityId: id,
        after: { total: run.totalCents },
      });
      return updated;
    });
  }

  cancel(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.run(tx, id);
      const definition = await this.defs.workflowAt(tx, PAYMENT_RUN_WORKFLOW, run.workflowVersion);
      const next = planTransition(definition, run.status, 'cancel', { userId: actor.userId, roles: caps });
      await tx.db
        .update(payment)
        .set({ status: 'cancelled', updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(payment.runId, id));
      await this.parts.release(tx, id);
      const updated = await this.saveRun(tx, run, { status: next.to });
      await tx.audit({
        action: 'finance.run-cancelled',
        entityType: FINANCE_RECORD,
        entityId: id,
        after: {},
      });
      return updated;
    });
  }

  /** Board rate for the setting and age; and the validation rules (licence, age, rate, days). */
  async rate(tx: Tx, row: ValidationRow) {
    const exceptions: { rule: string; message: string }[] = [];
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const age = child?.birthDate ? ageOn(child.birthDate, row.serviceFrom) : null;
    const max = Number(
      (await this.defs.decide(tx, FINANCE_TABLES.parameters, { parameter: 'max-age' })).outputs[0]?.[
        'value'
      ] ?? 21,
    );
    if (age === null) exceptions.push({ rule: 'birth-date', message: 'The child has no date of birth' });
    else if (age >= max)
      exceptions.push({ rule: 'age', message: `The child is ${age}; payments stop at ${max}` });
    const provider = await this.providers.get(tx, row.providerRefId);
    if (provider.licenceStatus === 'suspended')
      exceptions.push({ rule: 'licence', message: `${provider.name}: licence suspended` });
    const { setting } = await this.cases.placement(tx, row.placementId);
    // Increment 187 (FIN-PAY-15): the rate in effect on the service date.
    const serviceDate = Number(row.serviceFrom.replaceAll('-', ''));
    const r = await this.defs.decide(tx, FINANCE_TABLES.boardRate, { setting, age: age ?? 0, serviceDate });
    const dailyRateCents = Number(r.outputs[0]?.['dailyRateCents'] ?? 0);
    if (!dailyRateCents)
      exceptions.push({
        rule: 'rate',
        message: 'No board rate for this setting (paid by provider contract or not paid)',
      });
    if (row.days <= 0) exceptions.push({ rule: 'days', message: 'No placement days in the month' });
    return {
      dailyRateCents,
      rateRef: `${r.tableKey}@v${r.tableVersion}#${r.matchedRuleIds[0] ?? ''}`,
      exceptions,
    };
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const run = await this.run(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, PAYMENT_RUN_WORKFLOW, run.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, run.status, action, actor);
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', request.submittedBy, actor);
      await tx.db
        .update(payment)
        .set({ status: 'approved', updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(payment.runId, run.id));
    }
    // Increment 186 (FD 14 Payment Date): the agency date the run is approved.
    const paidOn = action === 'approve' ? localDate(tx.now, await this.calendar.timeZone(tx)) : null;
    if (paidOn) await this.parts.settle(tx, run.id, actor, paidOn);
    await this.saveRun(tx, run, {
      status: next.to,
      decidedBy: actor.userId,
      decisionNote: note ?? null,
      ...(paidOn ? { paidOn } : {}),
    });
    await tx.audit({
      action: `finance.run-${action === 'approve' ? 'approved' : 'returned'}`,
      entityType: FINANCE_RECORD,
      entityId: run.id,
      after: { total: run.totalCents, note },
    });
  }

  async validation(tx: Tx, id: string): Promise<ValidationRow> {
    const [row] = await tx.db.select().from(placementValidation).where(eq(placementValidation.id, id));
    if (!row) throw new NotFoundError('Validation not found');
    return row;
  }

  async run(tx: Tx, id: string): Promise<RunRow> {
    const [row] = await tx.db.select().from(paymentRun).where(eq(paymentRun.id, id));
    if (!row) throw new NotFoundError('Payment run not found');
    return row;
  }

  private async saveRun(tx: Tx, current: RunRow, changes: Partial<RunRow>) {
    const [row] = await tx.db
      .update(paymentRun)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(paymentRun.id, current.id), eq(paymentRun.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this run. Reload it.');
    return row;
  }
}
