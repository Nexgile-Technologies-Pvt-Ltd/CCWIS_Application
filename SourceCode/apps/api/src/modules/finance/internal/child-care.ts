import { ValidationError } from '@ccwis/contracts';
import { type DecisionTable, evaluate as decide, type Scalar } from '@ccwis/engine-rules';

/**
 * The authorised amount of a child-care ancillary payment (increment 160): the child's age band on
 * the first day of care, the provider type's full-day rate, the region's percentage and the unit of
 * care give the unit rate; the units asked for, within the most a month for the months covered, give
 * the amount. Pure: the tables come in, amounts are integer cents, and every step is in the trace.
 */
export interface ChildCareInput {
  /** The child's age in whole months on `fromOn`. */
  readonly ageMonths: number;
  /** Code table `child-care-provider-type`. */
  readonly providerType: string;
  /** Code table `child-care-region`. */
  readonly region: string;
  /** Code table `child-care-unit`. */
  readonly unit: string;
  /** Units of care in the period (days, hours or weeks). */
  readonly quantity: number;
  readonly fromOn: string;
  readonly toOn: string;
}

export interface ChildCareTables {
  readonly ageBand: DecisionTable;
  readonly rate: DecisionTable;
  readonly region: DecisionTable;
  readonly unit: DecisionTable;
}

export interface ChildCareResult {
  readonly band: string;
  readonly fullDayCents: number;
  readonly regionPercent: number;
  readonly unitRateCents: number;
  readonly unit: string;
  readonly quantity: number;
  readonly months: number;
  readonly maxQuantity: number;
  readonly amountCents: number;
  readonly trace: readonly { readonly label: string; readonly value: string; readonly ref: string }[];
  readonly ruleRefs: readonly string[];
}

/** Calendar months the dates touch (August 20 to September 5 is two). */
export function monthsCovered(fromOn: string, toOn: string): number {
  const [fy, fm] = fromOn.split('-').map(Number) as [number, number];
  const [ty, tm] = toOn.split('-').map(Number) as [number, number];
  return ty * 12 + tm - (fy * 12 + fm) + 1;
}

/** Whole months of age on a date. */
export function ageInMonths(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = onDate.split('-').map(Number) as [number, number, number];
  return (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0);
}

const usd = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export function childCareAmount(input: ChildCareInput, t: ChildCareTables): ChildCareResult {
  const refs = new Set<string>();
  const look = (table: DecisionTable, facts: Record<string, Scalar>) => {
    const r = decide(table, facts);
    refs.add(`${r.tableKey}@v${r.tableVersion}`);
    return r.outputs[0] ?? null;
  };
  if (input.toOn < input.fromOn) throw invalid('toOn', 'The end date cannot be before the start date.');
  if (!Number.isFinite(input.quantity) || input.quantity <= 0)
    throw invalid('quantity', 'Enter how many units of care.');
  if (input.ageMonths < 0) throw invalid('fromOn', 'Care cannot start before the child is born.');
  const band = String(look(t.ageBand, { ageMonths: input.ageMonths })?.['band'] ?? 'none');
  if (band === 'none') throw invalid('childPersonId', 'The child is past the age for child-care payments.');
  const full = look(t.rate, { providerType: input.providerType, band })?.['fullDayCents'];
  if (typeof full !== 'number')
    throw invalid('providerType', `No child-care rate for this provider type and the ${band} band.`);
  const percent = Number(look(t.region, { region: input.region })?.['percent'] ?? 100);
  const u = look(t.unit, { unit: input.unit });
  if (!u) throw invalid('unit', `Unknown unit of care ${input.unit}.`);
  const unitRate = Math.round((full * percent * Number(u['numerator'])) / (100 * Number(u['denominator'])));
  const months = monthsCovered(input.fromOn, input.toOn);
  const maxQuantity = Number(u['maxPerMonth']) * months;
  if (input.quantity > maxQuantity)
    throw invalid(
      'quantity',
      `At most ${maxQuantity} ${input.unit} units for ${months} month${months === 1 ? '' : 's'}.`,
    );
  const amount = Math.round(unitRate * input.quantity);
  return {
    band,
    fullDayCents: full,
    regionPercent: percent,
    unitRateCents: unitRate,
    unit: input.unit,
    quantity: input.quantity,
    months,
    maxQuantity,
    amountCents: amount,
    trace: [
      {
        label: 'Age band',
        value: `${band} (${input.ageMonths} months on ${input.fromOn})`,
        ref: t.ageBand.key,
      },
      { label: 'Full-day rate', value: `${usd(full)} (${input.providerType})`, ref: t.rate.key },
      { label: 'Region', value: `${percent}% (${input.region})`, ref: t.region.key },
      {
        label: 'Unit rate',
        value: `${usd(unitRate)} a ${input.unit} (${String(u['numerator'])}/${String(u['denominator'])} of a full day)`,
        ref: t.unit.key,
      },
      {
        label: 'Units',
        value: `${input.quantity} of at most ${maxQuantity} (${String(u['maxPerMonth'])} a month × ${months})`,
        ref: t.unit.key,
      },
      { label: 'Authorised amount', value: usd(amount), ref: t.rate.key },
    ],
    ruleRefs: [...refs],
  };
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError(message, [{ field, code: 'INVALID', message }]);
}
