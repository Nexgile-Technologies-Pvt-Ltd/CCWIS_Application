import {
  answers,
  type Criterion,
  criterion as c,
  daysBetween,
  type IveParameters,
  type OrderFact,
} from './ive-components.js';
import { placementCriterion, ssiCriterion } from './ive-initial.js';

/**
 * Title IV-E foster care redetermination criteria (FD 11 redetermination and episode end; S3-MX
 * r17–r146; increment 170). Pure. `ive.redetermination-outcome` turns them into the outcome.
 */
export interface RedeterminationFacts {
  readonly periodNo: number;
  readonly periodStart: string;
  readonly periodEnd: string;
  /**
   * Increment 191: a period split at the age-limit birthday looks for the yearly finding across its
   * annual period (`findingWindow`), and a voluntary first period keeps its number before the split.
   */
  readonly findingFrom?: string;
  readonly findingTo?: string;
  readonly basePeriodNo?: number;
  readonly today: string;
  readonly removedOn: string;
  /** removal-manner; safe haven counts as court-ordered here. */
  readonly manner: string;
  /** Outcome of the approved initial determination, or null when it is not approved. */
  readonly initialOutcome: string | null;
  readonly ageAtPeriodStart: number | null;
  readonly orders: readonly (OrderFact & { readonly reasonableEffortsPermanency: boolean | null })[];
  /** The redetermination worksheet (`ive.redetermination`), or null. */
  readonly worksheet: Readonly<Record<string, unknown>> | null;
  /** Increment 78 (Q15-2): the extended foster care condition recorded for a youth 18 or older. */
  readonly extensionCondition?: string | null;
  /** Reimbursability of the placement in the period. */
  readonly placement: string;
  /** For a VPA (`ive.vpa-type`): the finding needed within 180 days and the finding needed later. */
  /** Increment 183: the code-table labels of the recorded lapse type and kind, for the message. */
  readonly lapseLabels?: { readonly type: string | null; readonly kind: string | null };
  readonly vpa?: {
    readonly finding180: string;
    readonly laterFinding: string;
    readonly from: string | null;
  } | null;
}

const FINDING: Record<
  string,
  { label: string; met: (o: RedeterminationFacts['orders'][number]) => boolean }
> = {
  refpp: {
    label: 'Reasonable efforts to finalise the permanency plan',
    met: (o) => o.reasonableEffortsPermanency === true,
  },
  'best-interest': { label: 'Best-interest finding', met: (o) => o.bestInterest === true },
  'ctw-and-re': {
    label: 'Contrary to the welfare and reasonable efforts',
    met: (o) => o.contraryToWelfare === true && o.reasonableEffortsPrevent === true,
  },
};

function courtCriteria(f: RedeterminationFacts, p: IveParameters): Criterion[] {
  const vpa = f.manner === 'voluntary' ? f.vpa : null;
  if (f.manner === 'voluntary' && !vpa)
    return [
      c(
        'court-vpa',
        'court-order',
        'Voluntary placement finding',
        'missing',
        'Record the type of voluntary placement agreement on the initial worksheet',
      ),
      c(
        'court-finding',
        'court-order',
        'Later judicial finding',
        'n/a',
        'Depends on the type of voluntary placement agreement',
      ),
    ];
  if (vpa && (f.basePeriodNo ?? f.periodNo) === 1) {
    // The first VPA period: the finding within 180 days of the agreement (42 U.S.C. 672(e)).
    const need = FINDING[vpa.finding180]!;
    const from = vpa.from;
    const v = (r: string, why: string) =>
      c('court-vpa', 'court-order', `${need.label} within ${p.vpaDays} days`, r, why);
    const nil = c(
      'court-finding',
      'court-order',
      'Later judicial finding',
      'n/a',
      'Not due in the first voluntary period',
    );
    if (!from) return [v('missing', 'Record the date the voluntary placement agreement was signed'), nil];
    const found = f.orders.find(
      (o) => o.orderedOn >= from && daysBetween(from, o.orderedOn) <= p.vpaDays && need.met(o),
    );
    if (found) return [v('pass', `${need.label} on ${found.orderedOn}`), nil];
    return [
      daysBetween(from, f.today) <= p.vpaDays
        ? v('missing', `${need.label} due within ${p.vpaDays} days of the voluntary placement`)
        : v('fail', `No ${need.label.toLowerCase()} within ${p.vpaDays} days of the voluntary placement`),
      nil,
    ];
  }
  // Later periods: the finding within the review period (FD 11 "for the selected review period").
  const need = FINDING[vpa ? vpa.laterFinding : 'refpp']!;
  const f2 = (r: string, why: string) => c('court-finding', 'court-order', need.label, r, why);
  const from = f.findingFrom ?? f.periodStart;
  const to = f.findingTo ?? f.periodEnd;
  const found = f.orders.find((o) => o.orderedOn >= from && o.orderedOn <= to && need.met(o));
  return [
    c(
      'court-vpa',
      'court-order',
      'Voluntary placement finding',
      'n/a',
      vpa ? 'Checked in the first period' : 'Not a voluntary placement',
    ),
    found
      ? f2('pass', `Court finding on ${found.orderedOn} (next due by ${addYear(found.orderedOn)})`)
      : f.today <= to
        ? f2('missing', `Finding due in the review period ending ${to}`)
        : f2('fail', `No finding in the review period ${from} to ${to}: not reimbursable until it is made`),
  ];
}

/** Increment 191: code `none` of table ive-extension-condition (the youth meets no condition). */
export const NO_CONDITION = 'none';

const addYear = (d: string) => `${Number(d.slice(0, 4)) + 1}${d.slice(4)}`;

/** Age (under 18, or up to the agency's extension age) and the 18–21 condition. */
function ageCriteria(f: RedeterminationFacts, p: IveParameters): Criterion[] {
  const age = f.ageAtPeriodStart;
  if (age === null)
    return [
      c('age', 'demographics', 'Age', 'missing', 'Date of birth not recorded'),
      c('extended', 'demographics', '18–21 criteria', 'n/a', ''),
    ];
  if (age < p.ageLimit)
    return [
      c('age', 'demographics', 'Age', 'pass', `${age} at the start of the period`),
      c('extended', 'demographics', '18–21 criteria', 'n/a', 'Under 18'),
    ];
  const until = p.extensionAge ?? p.ageLimit;
  if (age >= until)
    return [
      c(
        'age',
        'demographics',
        'Age',
        'fail',
        until > p.ageLimit
          ? `${age}: past the extended foster care age (${until})`
          : `${age}: the agency does not extend foster care past ${p.ageLimit}`,
      ),
      c('extended', 'demographics', '18–21 criteria', 'n/a', ''),
    ];
  const label = `Age ${age}: extended foster care to ${until}`;
  const cond = f.extensionCondition;
  return [
    c('age', 'demographics', 'Age', 'pass', label),
    !cond
      ? c(
          'extended',
          'demographics',
          '18–21 criteria',
          'missing',
          'Record the condition the youth meets (42 U.S.C. 675(8)(B)(iv))',
        )
      : cond === NO_CONDITION
        ? // Increment 191 (S3-MX r31, r36 "18-21 criteria fail" → Eligible Non ReImbursable).
          c('extended', 'demographics', '18–21 criteria', 'fail', 'The youth meets none of the conditions')
        : (p.extensionConditions ?? []).includes(cond)
          ? c('extended', 'demographics', '18–21 criteria', 'pass', `Condition met: ${cond}`)
          : c(
              'extended',
              'demographics',
              '18–21 criteria',
              'fail',
              `${cond} is not a condition the agency accepts`,
            ),
  ];
}

export function evaluateRedetermination(f: RedeterminationFacts, p: IveParameters): Criterion[] {
  const w = answers(f.worksheet);
  const initial =
    f.initialOutcome === null
      ? c(
          'initial',
          'initial',
          'Initial determination',
          'missing',
          'The initial determination is not approved',
        )
      : f.initialOutcome.startsWith('eligible')
        ? c('initial', 'initial', 'Initial determination', 'pass', 'Eligible at removal')
        : c(
            'initial',
            'initial',
            'Initial determination',
            'fail',
            'Not eligible at removal: the redetermination inherits the decision',
          );
  const resp = w.str('agencyResponsible');
  const responsible = c(
    'agency-responsible',
    'court-order',
    'IV-E agency responsible for placement and care',
    resp === 'yes' ? 'pass' : resp === 'no' ? 'fail' : 'missing',
    resp === 'yes'
      ? 'Yes'
      : resp === 'no'
        ? `The agency lost legal responsibility${w.has('lostResponsibilityOn') ? ` on ${w.str('lostResponsibilityOn')}` : ''}: the IV-E episode ends`
        : 'Answer "Is IV-E agency responsible for placement and care?"',
  );
  const lapseAnswer = w.str('lapse');
  const lapse = c(
    'lapse',
    'placement',
    'Lapses in placement and care responsibility',
    lapseAnswer === 'no' ? 'none' : lapseAnswer === 'yes' ? w.str('lapseType') || 'missing' : 'missing',
    lapseAnswer === 'no'
      ? 'No lapse'
      : lapseAnswer === 'yes'
        ? `${f.lapseLabels?.type ?? (w.str('lapseType') || 'Type not recorded')} lapse: ${f.lapseLabels?.kind ?? (w.str('lapseKind') || 'kind not recorded')}`
        : 'Answer whether there were lapses in placement and care responsibility',
  );
  return [
    initial,
    responsible,
    lapse,
    ...courtCriteria(f, p),
    ...ageCriteria(f, p),
    placementCriterion(f.placement),
    ssiCriterion(f.worksheet),
  ];
}
