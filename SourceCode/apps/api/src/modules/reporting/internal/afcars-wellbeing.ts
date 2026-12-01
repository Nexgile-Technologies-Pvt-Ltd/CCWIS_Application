import type { PersonWellbeing } from '../../person/person.api.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

type Err = (element: string, kind: ElementError['kind'], message: string) => void;

const CONDITIONS = [
  'intellectual-disability',
  'autism',
  'visual',
  'hearing',
  'orthopedic',
  'mental-emotional',
  'adhd',
  'serious-mental',
  'developmental-delay',
  'developmental-disability',
  'other',
];

/** Dates as `YYYY-MM-DD`; a record is current on a day when it started by then and has not ended. */
const current = (r: { fromOn: string | null; toOn: string | null }, on: string) =>
  (!r.fromOn || r.fromOn <= on) && (!r.toOn || r.toOn >= on);

export interface WellbeingContext {
  /** The removal date of the child's latest episode in the record. */
  readonly episodeStart: string;
  /** The earlier of the last day of the period and the child's exit (1355.44(b)(11)). */
  readonly asOf: string;
  readonly periodEnd: string;
  /** (b)(13)(iii): a child of the youth placed with the youth during the period. */
  readonly placedWithChildren: boolean;
}

function conditions(w: PersonWellbeing | undefined, ctx: WellbeingContext, map: AfcarsMapper, err: Err) {
  const assessed = (w?.health ?? []).some(
    (h) =>
      h.type === 'assessment' && h.fromOn !== null && h.fromOn >= ctx.episodeStart && h.fromOn <= ctx.asOf,
  );
  const diagnosed = (w?.health ?? []).filter((h) => h.type === 'condition' && h.afcarsCondition);
  for (const h of diagnosed.filter((x) => !map('b.10', x.afcarsCondition!)))
    err('b.10', 'invalid', `Condition category "${h.afcarsCondition}" has no federal mapping.`);
  const categories = diagnosed.length
    ? Object.fromEntries(
        CONDITIONS.map((c) => {
          const label = map('b.10', c)?.value ?? c;
          const records = diagnosed.filter((h) => h.afcarsCondition === c);
          const value = records.some((r) => current(r, ctx.asOf))
            ? 'Existing condition'
            : records.length
              ? 'Previous condition'
              : 'Does not apply';
          return [label, value];
        }),
      )
    : null;
  return {
    'b.9': assessed ? 'yes' : 'no',
    'b.10': {
      status: diagnosed.length
        ? 'Child has a diagnosed condition'
        : assessed
          ? 'Exam or assessment conducted and none of the conditions apply'
          : 'No exam or assessment conducted',
      conditions: categories,
    },
  };
}

function education(w: PersonWellbeing | undefined, ctx: WellbeingContext, map: AfcarsMapper, err: Err) {
  const at = (on: string) =>
    (w?.education ?? [])
      .filter((e) => current(e, on))
      .sort((a, b) => (b.fromOn ?? '').localeCompare(a.fromOn ?? ''))[0];
  const enrolled = at(ctx.asOf);
  const levelled = at(ctx.periodEnd) ?? enrolled;
  const coded = (element: string, code: string | null | undefined, what: string) => {
    if (!code) {
      err(element, 'missing', `${what} is not recorded on a current education record.`);
      return null;
    }
    const value = map(element, code)?.value ?? null;
    if (!value) err(element, 'invalid', `${what} "${code}" has no federal mapping.`);
    return value;
  };
  if (!enrolled) err('b.14', 'missing', 'No current education record says whether the child has an IEP.');
  return {
    'b.11': coded('b.11', enrolled?.enrollment, 'School enrollment'),
    'b.12': coded('b.12', levelled?.level, 'Educational level'),
    // Increment 155: CJAMS "Special Education?" (IEP or IFSP); records from before it use the IEP flag.
    'b.14': enrolled ? (enrolled.specialEducation ?? (enrolled.iep ? 'yes' : 'no')) : null,
  };
}

function prior(
  element: 'b.15' | 'b.16',
  answer: string | null | undefined,
  on: string | null | undefined,
  err: Err,
  intercountry?: boolean | null,
) {
  const what = element === 'b.15' ? 'Prior adoption' : 'Prior guardianship';
  if (!answer) err(element, 'missing', `${what} is not recorded on the person.`);
  else if (answer === 'yes' && !on) err(element, 'missing', `${what}: the date is not recorded.`);
  return {
    answer: answer ?? null,
    month: answer === 'yes' && on ? on.slice(0, 7) : null,
    ...(element === 'b.15'
      ? { intercountry: answer === 'yes' && intercountry != null ? (intercountry ? 'yes' : 'no') : null }
      : {}),
  };
}

/**
 * AFCARS 1355.44(b)(9)–(b)(16) (increment 36) from the person record: the health assessment and
 * diagnosed conditions, school enrollment, educational level and special education, pregnancy and
 * parenting, and a prior adoption or guardianship. Not recorded is missing, never defaulted.
 */
export function wellbeingElements(
  w: PersonWellbeing | undefined,
  ctx: WellbeingContext,
  map: AfcarsMapper,
  err: Err,
) {
  const parenting = (w?.childIds.length ?? 0) > 0;
  return {
    ...conditions(w, ctx, map, err),
    ...education(w, ctx, map, err),
    'b.13': {
      pregnant: (w?.health ?? []).some((h) => h.type === 'pregnancy' && current(h, ctx.periodEnd))
        ? 'yes'
        : 'no',
      parenting: parenting ? 'yes' : 'no',
      placedTogether: parenting ? (ctx.placedWithChildren ? 'yes' : 'no') : 'not applicable',
    },
    'b.15': prior('b.15', w?.priorAdoption, w?.priorAdoptionOn, err, w?.priorAdoptionIntercountry),
    'b.16': prior('b.16', w?.priorGuardianship, w?.priorGuardianshipOn, err),
  };
}
