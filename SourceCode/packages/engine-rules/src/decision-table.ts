import { ValidationError } from '@ccwis/contracts';

/**
 * Decision tables on the DMN table model (engineering-standard §6.2, ADR-005).
 * v0 supports the UNIQUE, FIRST and COLLECT hit policies and a small, explicit condition
 * vocabulary standing in for the FEEL subset. Every evaluation reports the table key and version.
 */
export type Scalar = string | number | boolean | null;

export type Condition =
  | { readonly any: true }
  | { readonly eq: Scalar }
  | { readonly ne: Scalar }
  | { readonly lt: number }
  | { readonly lte: number }
  | { readonly gt: number }
  | { readonly gte: number }
  | { readonly in: readonly Scalar[] }
  | { readonly between: readonly [number, number] };

export type HitPolicy = 'UNIQUE' | 'FIRST' | 'COLLECT';

export interface DecisionRule {
  readonly id: string;
  /** One condition per input, in input order. */
  readonly when: readonly Condition[];
  readonly then: Readonly<Record<string, Scalar>>;
}

export interface DecisionTable {
  readonly key: string;
  readonly version: number;
  readonly hitPolicy: HitPolicy;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly rules: readonly DecisionRule[];
}

export interface DecisionResult {
  readonly tableKey: string;
  readonly tableVersion: number;
  readonly matchedRuleIds: readonly string[];
  readonly outputs: readonly Readonly<Record<string, Scalar>>[];
}

function asNumber(value: Scalar): number | null {
  return typeof value === 'number' ? value : null;
}

function compare(value: Scalar, bound: number, test: (a: number, b: number) => boolean): boolean {
  const n = asNumber(value);
  return n !== null && test(n, bound);
}

export function matches(condition: Condition, value: Scalar): boolean {
  if ('any' in condition) return true;
  if ('eq' in condition) return value === condition.eq;
  if ('ne' in condition) return value !== condition.ne;
  if ('lt' in condition) return compare(value, condition.lt, (a, b) => a < b);
  if ('lte' in condition) return compare(value, condition.lte, (a, b) => a <= b);
  if ('gt' in condition) return compare(value, condition.gt, (a, b) => a > b);
  if ('gte' in condition) return compare(value, condition.gte, (a, b) => a >= b);
  if ('in' in condition) return condition.in.includes(value);
  const n = asNumber(value);
  return n !== null && n >= condition.between[0] && n <= condition.between[1];
}

export function evaluate(table: DecisionTable, facts: Readonly<Record<string, Scalar>>): DecisionResult {
  const missing = table.inputs.filter((i) => !(i in facts));
  if (missing.length > 0) {
    throw new ValidationError(
      `Decision table ${table.key} is missing inputs`,
      missing.map((field) => ({ field, code: 'INPUT_MISSING', message: `Input ${field} is required` })),
    );
  }
  const hits = table.rules.filter((rule) =>
    table.inputs.every((input, i) => matches(rule.when[i] ?? { any: true }, facts[input] ?? null)),
  );
  if (table.hitPolicy === 'UNIQUE' && hits.length > 1) {
    throw new ValidationError(`Decision table ${table.key} v${table.version} matched more than one rule`, [
      { code: 'UNIQUE_VIOLATION', message: hits.map((h) => h.id).join(', ') },
    ]);
  }
  const selected = table.hitPolicy === 'FIRST' ? hits.slice(0, 1) : hits;
  return {
    tableKey: table.key,
    tableVersion: table.version,
    matchedRuleIds: selected.map((r) => r.id),
    outputs: selected.map((r) => r.then),
  };
}
