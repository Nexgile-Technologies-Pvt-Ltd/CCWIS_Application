import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { receivablePaymentPlan, receivableTransaction } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { localDate } from './months.js';
import { type PlanOption, planTerms } from './payment-plan.js';
import { loadReceivable, RECEIVABLE_RECORD } from './receivables.js';

export interface PlanInput {
  readonly option: PlanOption;
  /** Whole percent, cents a month, or months, as the option says. */
  readonly value: number;
  readonly startOn: string;
  readonly reasons?: string | undefined;
}

const TEMPLATES = 'finance.collection-notice-templates';
const FOR_STATUS = 'finance.collection-notice-for-status';
/** The columns the fiscal audit trail lists, by table, with their labels. */
const TRAIL: Record<string, { label: string; columns: Record<string, string> }> = {
  'finance.receivable': {
    label: 'Receivable',
    columns: {
      status: 'Status',
      balance_cents: 'Balance (cents)',
      original_cents: 'Overpayment (cents)',
      collection_status: 'Collection status',
      receivable_number: 'Receivable number',
    },
  },
  'finance.receivable_transaction': {
    label: 'Collection',
    columns: { kind: 'Kind', amount_cents: 'Amount (cents)', status: 'Status', reason: 'Reason' },
  },
  'finance.receivable_payment_plan': {
    label: 'Payment plan',
    columns: { monthly_cents: 'Monthly amount (cents)', months: 'Months', status: 'Status' },
  },
};

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Increment 169: payment plans (FD 14 image 9), collection notices (FD 14 image 5 "Generate
 * Notices"; product-default wording, Q169-4) and the fiscal audit trail (FD 14 image 16 FISCAL AUDIT
 * TRAIL: every captured change of the receivable, its collections and plans, with who and when).
 */
@Injectable()
export class ReceivablePlans {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  /** A new plan for an open receivable; it replaces the current one. No approval (the sources show none). */
  plan(actor: ActorContext, id: string, input: PlanInput) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReceivable(tx, id);
      if (row.status !== 'open')
        throw new InvalidTransitionError('Only an open receivable takes a payment plan.');
      const today = localDate(tx.now, await this.calendar.timeZone(tx));
      if (input.startOn < today) {
        const message = 'The plan cannot start in the past.';
        throw new ValidationError(message, [{ field: 'startOn', code: 'INVALID', message }]);
      }
      const terms = planTerms(input.option, input.value, row.balanceCents, input.startOn);
      const replaced = await tx.db
        .update(receivablePaymentPlan)
        .set({ status: 'replaced', updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(receivablePaymentPlan.receivableId, id), eq(receivablePaymentPlan.status, 'active')))
        .returning({ id: receivablePaymentPlan.id });
      const [plan] = await tx.db
        .insert(receivablePaymentPlan)
        .values({
          agencyId: actor.agencyId,
          receivableId: id,
          option: input.option,
          ...terms,
          balanceCents: row.balanceCents,
          startOn: input.startOn,
          reasons: input.reasons?.trim() || null,
          status: 'active',
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'finance.receivable-payment-plan',
        entityType: RECEIVABLE_RECORD,
        entityId: id,
        after: { planId: plan!.id, option: input.option, ...terms, replaced: replaced.map((r) => r.id) },
      });
      return plan;
    });
  }

  /** The notices, each filled in for this receivable; the one for its collection status is marked. */
  notices(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.readable(tx, id, caps);
      const table = await this.defs.rule(tx, TEMPLATES);
      const current = row.collectionStatus
        ? String(
            (await this.defs.decide(tx, FOR_STATUS, { collectionStatus: row.collectionStatus })).outputs[0]?.[
              'template'
            ] ?? '',
          )
        : '';
      const provider = await this.providers.get(tx, row.providerRefId);
      const today = localDate(tx.now, await this.calendar.timeZone(tx));
      const facts: Record<string, string> = {
        providerName: provider.name,
        receivableNumber: row.receivableNumber ?? '',
        balance: money(row.balanceCents),
        owed: money(row.originalCents),
        identifiedOn: row.identifiedOn ?? '',
        serviceFrom: row.serviceFrom ?? 'not recorded',
        serviceTo: row.serviceTo ?? 'not recorded',
        today,
      };
      const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => facts[k] ?? '');
      return table.rules.map((r) => {
        const template = String((r.when[0] as { eq?: unknown } | undefined)?.eq ?? r.id);
        return {
          template,
          title: fill(String(r.then['title'] ?? '')),
          body: fill(String(r.then['body'] ?? '')),
          forCollectionStatus: template === current,
        };
      });
    });
  }

  /** Increment 139's rule: a receivable tied to a case reads only when the case is listable. */
  private async readable(tx: Tx, id: string, caps: readonly string[]) {
    const row = await loadReceivable(tx, id);
    if (row.caseId) {
      const shown = await listableCases(this.cases, tx, caps, ['finance.payment.read'], [row.caseId]);
      if (!shown.has(row.caseId)) throw new NotFoundError('Receivable not found');
    }
    return row;
  }

  /** The finance worker generated (printed) a notice: audited. */
  generated(actor: ActorContext, id: string, template: string) {
    return this.uow.run(actor, async (tx) => {
      await loadReceivable(tx, id);
      const table = await this.defs.rule(tx, TEMPLATES);
      if (!table.rules.some((r) => (r.when[0] as { eq?: unknown } | undefined)?.eq === template)) {
        const message = 'Choose one of the collection notices.';
        throw new ValidationError(message, [{ field: 'template', code: 'INVALID', message }]);
      }
      await tx.audit({
        action: 'finance.receivable-notice-generated',
        entityType: RECEIVABLE_RECORD,
        entityId: id,
        after: { template },
      });
      return { id, template };
    });
  }

  auditTrail(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await this.readable(tx, id, caps);
      const entries = await tx.db
        .select({ id: receivableTransaction.id })
        .from(receivableTransaction)
        .where(eq(receivableTransaction.receivableId, id));
      const plans = await tx.db
        .select({ id: receivablePaymentPlan.id })
        .from(receivablePaymentPlan)
        .where(eq(receivablePaymentPlan.receivableId, id));
      const ids: Record<string, string[]> = {
        'finance.receivable': [id],
        'finance.receivable_transaction': entries.map((e) => e.id),
        'finance.receivable_payment_plan': plans.map((p) => p.id),
      };
      const out = [];
      for (const [table, rowIds] of Object.entries(ids)) {
        if (!rowIds.length) continue;
        const spec = TRAIL[table]!;
        for (const c of await this.history.changes(tx, table, rowIds)) {
          const changes = Object.entries(spec.columns).flatMap(([column, label]) => {
            const before = c.before?.[column] ?? null;
            const after = c.after?.[column] ?? null;
            return c.after && column in c.after && String(before) !== String(after)
              ? [
                  {
                    field: label,
                    from: before === null ? '' : String(before),
                    to: after === null ? '' : String(after),
                  },
                ]
              : [];
          });
          if (changes.length)
            out.push({ at: c.occurredAt, actorId: c.actorId, record: spec.label, action: c.action, changes });
        }
      }
      const names = await this.users.names(tx, [
        ...new Set(out.flatMap((e) => (e.actorId ? [e.actorId] : []))),
      ]);
      return out
        .map(({ actorId, ...e }) => ({ ...e, by: actorId ? (names[actorId] ?? 'Unknown user') : 'System' }))
        .sort((a, b) => b.at.localeCompare(a.at));
    });
  }
}
