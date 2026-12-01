import { type ErrorDetail, eventName, ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `config` module (ADR-0004; data model §2.2): governed configuration.
 * Other modules read effective configuration through these types; they never query config tables.
 */
export type ConfigObjectType =
  | 'workflow'
  | 'form'
  | 'rule'
  | 'code-table'
  | 'notification'
  | 'letter'
  | 'interface'
  | 'role'
  | 'case-type'
  | 'numbering';

export type PackageStatus = 'draft' | 'submitted' | 'approved' | 'returned' | 'promoted' | 'rolled-back';

export interface ConfigurationVersionView {
  readonly id: string;
  readonly type: ConfigObjectType;
  readonly key: string;
  readonly versionNo: number;
  readonly status: string;
  readonly effectiveFrom: string | null;
}

export interface ChangePackageView {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly status: PackageStatus;
  readonly createdBy: string;
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
  readonly approvalNote: string | null;
  readonly versions: readonly ConfigurationVersionView[];
  /** Actions the current user may take now; the server re-checks on every command. */
  readonly availableActions: readonly string[];
  readonly links: Readonly<Record<string, string>>;
}

export interface CodeValueView {
  readonly key: string;
  readonly label: string;
  readonly sortOrder: number;
  readonly federalMapping: Record<string, string> | null;
}

export const CONFIG_EVENTS = {
  packageSubmitted: eventName('config', 'ChangePackage', 'Submitted'),
  packageApproved: eventName('config', 'ChangePackage', 'Approved'),
  packageReturned: eventName('config', 'ChangePackage', 'Returned'),
  packagePromoted: eventName('config', 'ChangePackage', 'Promoted'),
} as const;

/** Effective code values for other modules (validation of keyed answers, PR10). */
export interface CodeTableReader {
  values(tx: Tx, tableKey: string): Promise<CodeValueView[]>;
  keys(tx: Tx, tableKey: string): Promise<string[]>;
  /**
   * Increment 148: the latest label a value ever had, retired values included, so a record keeps
   * reading well after its value leaves the list (null when the table never had it).
   */
  labelOf(tx: Tx, tableKey: string, valueKey: string): Promise<string | null>;
}
export const CODE_TABLE_READER = Symbol('CODE_TABLE_READER');

/** One coded field to check: the request field, its code table and the submitted value(s). */
export interface CodeCheck {
  readonly field: string;
  readonly table: string;
  readonly value: string | readonly string[] | null | undefined;
}

/**
 * Rejects values that are not current codes in their table, so coded data stays reportable (data
 * quality: federal extracts map from code values). Empty values are left to the required-field rules.
 */
export async function assertCodes(
  tx: Tx,
  codes: CodeTableReader,
  checks: readonly CodeCheck[],
): Promise<void> {
  const problems: ErrorDetail[] = [];
  for (const check of checks) {
    const values = check.value == null ? [] : typeof check.value === 'string' ? [check.value] : check.value;
    if (values.length === 0) continue;
    const allowed = new Set(await codes.keys(tx, check.table));
    for (const v of values) {
      if (!allowed.has(v))
        problems.push({
          field: check.field,
          code: 'UNKNOWN_CODE',
          message: `Choose a current value; "${v}" is not one.`,
        });
    }
  }
  if (problems.length) throw new ValidationError('Choose values from the lists.', problems);
}

/**
 * Increment 130: the agency's holidays (code table agency-holiday, yyyy-mm-dd keys), skipped when
 * timers count business days. An agency without the table has none.
 */
export async function agencyHolidays(tx: Tx, codes: CodeTableReader): Promise<ReadonlySet<string>> {
  return new Set(await codes.keys(tx, 'agency-holiday').catch(() => []));
}

/** Loads the product-default configuration release into the tenant (provisioning). */
export interface ProductDefaultsLoader {
  load(tx: Tx): Promise<{ release: string; loaded: boolean }>;
}
export const PRODUCT_DEFAULTS_LOADER = Symbol('PRODUCT_DEFAULTS_LOADER');
