import type { Condition, DecisionRule } from '@ccwis/engine-rules';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { FINANCE_TABLES } from '../finance.api.js';
import { localDate } from './months.js';

/** One row of the Finance Foster Care Rate list (FD 14 image 23). */
export interface BoardRateRow {
  readonly id: string;
  readonly rateType: string | null;
  /** The placement structure / service: the product's placement setting (code table). */
  readonly structure: string | null;
  readonly effectiveFrom: string | null;
  readonly effectiveTo: string | null;
  readonly minAge: number | null;
  readonly maxAge: number | null;
  readonly monthlyRateCents: number | null;
  readonly dailyRateCents: number;
  readonly clothingAllowanceCents: number | null;
  readonly stipendCents: number | null;
  readonly differentialCents: number | null;
  /** Active (in effect today), Expired or Future. */
  readonly status: 'active' | 'expired' | 'future';
}

const asDate = (n: unknown): string | null => {
  const s = typeof n === 'number' ? String(n) : '';
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
};
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const eqValue = (c: Condition | undefined): string | null =>
  c && 'eq' in c && typeof c.eq === 'string' ? c.eq : null;

/**
 * Increment 187 (FD 14 "Foster Care Rate", image 23: FIN-PAY-15 and FIN-PAY-16): the board rate
 * rows of the decision table in force, as the rate list and the View Foster Care Rate window show
 * them. The rows are configuration (`finance.board-rate`, edited through change packages); the
 * catch-all row (not paid by the board rate) is not listed.
 */
@Injectable()
export class BoardRates {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  list(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const table = await this.defs.rule(tx, FINANCE_TABLES.boardRate);
      const today = localDate(tx.now, await this.calendar.timeZone(tx));
      return {
        tableVersion: table.version,
        rates: table.rules
          .filter((r) => eqValue(r.when[0]) && Number(r.then['dailyRateCents'] ?? 0) > 0)
          .map((r) => toRow(r, today)),
      };
    });
  }
}

function toRow(r: DecisionRule, today: string): BoardRateRow {
  const t = r.then;
  const from = asDate(t['effectiveFrom']);
  const to = asDate(t['effectiveTo']);
  const status = from && from > today ? 'future' : to && to < today ? 'expired' : 'active';
  return {
    id: r.id,
    rateType: typeof t['rateType'] === 'string' ? t['rateType'] : null,
    structure: eqValue(r.when[0]),
    effectiveFrom: from,
    effectiveTo: to,
    minAge: num(t['minAge']),
    maxAge: num(t['maxAge']),
    monthlyRateCents: num(t['monthlyRateCents']),
    dailyRateCents: Number(t['dailyRateCents'] ?? 0),
    clothingAllowanceCents: num(t['clothingAllowanceCents']),
    stipendCents: num(t['stipendCents']),
    differentialCents: num(t['differentialCents']),
    status,
  };
}
