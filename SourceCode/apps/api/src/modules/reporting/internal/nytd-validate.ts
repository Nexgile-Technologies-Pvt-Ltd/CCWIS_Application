import { NYTD_ELEMENTS, type NytdElement } from '@ccwis/model';
import { type DecisionTable, evaluate } from '@ccwis/engine-rules';
import type { DerivedYouth } from './nytd-derive.js';

/**
 * NYTD compliance (45 CFR 1356.85; increment 159). Pure. Each element of a record is checked by the
 * configured decision table `reporting.nytd-validation` (rules are data); the run then reports, per
 * element, the share of applicable records in error against the error-free standard, and the
 * outcomes participation against the participation standards. Federal extract: second review.
 */
export interface NytdError {
  readonly element: number;
  readonly kind: 'missing' | 'invalid' | 'inconsistent';
  readonly message: string;
}

const applies = (e: NytdElement, y: DerivedYouth) => {
  if (e.appliesTo === 'all') return true;
  if (e.appliesTo === 'served') return y.populations.includes('served');
  if (y.survey === 'none') return false;
  return e.appliesTo === 'survey' || y.elements['34'] === 'youth participated';
};

/** The element-level errors of one derived record. */
export function validateNytd(y: DerivedYouth, table: DecisionTable): NytdError[] {
  const errors: NytdError[] = [...y.notes];
  for (const e of NYTD_ELEMENTS) {
    const value = y.elements[String(e.n)] ?? '';
    const facts = {
      element: e.n,
      applies: applies(e, y) ? 'yes' : 'no',
      survey: y.survey,
      value,
      listed: value && e.values && !e.values.includes(value) ? 'no' : 'yes',
      related: e.related ? (y.elements[String(e.related)] ?? '') : '-',
      window: e.n === 35 ? y.window : '-',
    };
    for (const out of evaluate(table, facts).outputs)
      errors.push({
        element: e.n,
        kind: String(out['kind']) as NytdError['kind'],
        message: `${e.label} (${e.cite}) ${String(out['message'])}`,
      });
  }
  return errors;
}

export interface NytdElementSummary {
  readonly element: number;
  readonly cite: string;
  readonly label: string;
  readonly applicable: number;
  readonly inError: number;
  readonly percent: number;
  readonly withinThreshold: boolean;
}

/** Per element: records it applies to, records in error, and the error-free standard (1356.85(b)). */
export function summariseNytd(
  records: readonly { youth: DerivedYouth; errors: readonly NytdError[] }[],
  errorFreePercent: number,
): NytdElementSummary[] {
  return NYTD_ELEMENTS.map((e) => {
    const applicable = records.filter((r) => applies(e, r.youth)).length;
    const inError = records.filter((r) => r.errors.some((x) => x.element === e.n)).length;
    const percent = applicable ? Math.round((inError / applicable) * 1000) / 10 : 0;
    return {
      element: e.n,
      cite: e.cite,
      label: e.label,
      applicable,
      inError,
      percent,
      withinThreshold: percent <= 100 - errorFreePercent,
    };
  });
}

export interface NytdParticipation {
  readonly population: 'baseline' | 'followup';
  readonly group: 'in-care' | 'discharged';
  readonly youth: number;
  readonly participated: number;
  readonly percent: number;
  readonly standard: number;
  readonly met: boolean;
}

/** Outcomes participation by population and foster care status on the survey ((g)(34), (g)(36)). */
export function participationOf(
  records: readonly { youth: DerivedYouth }[],
  standards: { inCare: number; discharged: number },
): NytdParticipation[] {
  const out: NytdParticipation[] = [];
  for (const population of ['baseline', 'followup'] as const)
    for (const group of ['in-care', 'discharged'] as const) {
      const youth = records.filter(
        (r) => r.youth.survey === population && (r.youth.elements['36'] === 'yes') === (group === 'in-care'),
      );
      if (population === 'baseline' && group === 'discharged' && !youth.length) continue;
      const participated = youth.filter((r) => r.youth.elements['34'] === 'youth participated').length;
      const percent = youth.length ? Math.round((participated / youth.length) * 1000) / 10 : 0;
      const standard = group === 'in-care' ? standards.inCare : standards.discharged;
      out.push({
        population,
        group,
        youth: youth.length,
        participated,
        percent,
        standard,
        met: !youth.length || percent >= standard,
      });
    }
  return out;
}
