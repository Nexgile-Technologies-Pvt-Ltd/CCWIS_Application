import { eventName } from '@ccwis/contracts';
/** Public contract of the `finance` module (maintenance payments; increment 14). */
import type { Tx } from '../../infrastructure/unit-of-work.js';

export const FINANCE_RECORD = 'finance.payment-run';

/**
 * Guardianship and adoption subsidy agreements of the children, for AFCARS 1355.44(h)(14) (increment
 * 38; increment 272: the subsidy model, ADR-014). `program` is guardianship | adoption and
 * `agreementType` the code value of `subsidy-agreement-type`.
 */
export interface FinanceAfcarsSource {
  agreements(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<{ childPersonId: string; program: string; agreementType: string | null; status: string }[]>;
}
export const FINANCE_AFCARS_SOURCE = Symbol('FINANCE_AFCARS_SOURCE');
export const PAYMENT_RUN_WORKFLOW = 'finance.payment-run';
export const FINANCE_TABLES = {
  boardRate: 'finance.board-rate',
  parameters: 'finance.validation-parameters',
} as const;

/**
 * Increment 271 (ADR-014): the guardianship and adoption subsidy model. The pure rules (daily rate,
 * month amounts, rate period validation, cap, end dates, suspensions, placement overlap) and the
 * readers of its decision tables, for increments 272–279 and 282. Tables: db/src/schema/finance-subsidy*.ts.
 */
export * from './internal/subsidy-rates.js';
export * from './internal/subsidy-parameters.js';

/** Finance events for other modules and interfaces (increment 71). */
export const FINANCE_EVENTS = {
  /** D-5: the state financial system (SWIFT) issues the statewide vendor number. */
  vendorNumberRequested: eventName('finance', 'Vendor', 'NumberRequested'),
} as const;
