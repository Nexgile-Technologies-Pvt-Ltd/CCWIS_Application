import type { Condition, DecisionTable } from '@ccwis/engine-rules';

/**
 * NYTD compliance rules (45 CFR 1356.85(b): error-free data, free of missing, out-of-range and
 * internally inconsistent values; increment 159), as data. Every element of every record is
 * evaluated once with these facts:
 *
 * - `element`: the element number of 1356.83(g);
 * - `applies`: `yes` when the element is reported for this youth (served, survey, participated);
 * - `survey`: `baseline`, `followup` or `none`;
 * - `value`: the federal value, or '' when blank;
 * - `listed`: `no` when a value is given that is not in the element's federal value list;
 * - `related`: for a conditional element, the value of the element it depends on ((g)(53) on
 *   (g)(52), (g)(56)–(58) on (g)(55)); `-` for every other element;
 * - `window`: for (g)(35), `within`, `early` or `late` against the survey window (baseline,
 *   1356.82(a)(2)) or `outside` the report period (follow-up); `-` otherwise.
 *
 * Every matching row is an error on the element (COLLECT). An agency may add stricter rows.
 */
type Facts = Partial<
  Record<'element' | 'applies' | 'survey' | 'value' | 'listed' | 'related' | 'window', Condition>
>;
const INPUTS = ['element', 'applies', 'survey', 'value', 'listed', 'related', 'window'] as const;
const row = (id: string, when: Facts, kind: string, message: string) => ({
  id,
  when: INPUTS.map((i) => when[i] ?? { any: true as const }),
  then: { kind, message },
});
const NA = 'not applicable';

export const NYTD_VALIDATION: DecisionTable = {
  key: 'reporting.nytd-validation',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: [...INPUTS],
  outputs: ['kind', 'message'],
  rules: [
    row(
      'missing',
      { applies: { eq: 'yes' }, value: { eq: '' }, related: { eq: '-' } },
      'missing',
      'is not recorded.',
    ),
    row(
      'conditional-missing',
      { applies: { eq: 'yes' }, value: { eq: '' }, related: { eq: 'yes' } },
      'missing',
      'is not recorded; it is asked because the answer it depends on is yes.',
    ),
    row(
      'conditional-unanswered',
      { applies: { eq: 'yes' }, related: { eq: '' } },
      'missing',
      'cannot be checked: the answer it depends on is not recorded.',
    ),
    row(
      'marriage-not-applicable',
      { element: { eq: 53 }, applies: { eq: 'yes' }, value: { ne: NA }, related: { eq: 'no' } },
      'inconsistent',
      'must be "not applicable" when the youth had no children (1356.83(g)(52) is no).',
    ),
    row(
      'insurance-not-applicable',
      {
        element: { in: [56, 57, 58] },
        applies: { eq: 'yes' },
        value: { ne: NA },
        related: { in: ['no', "don't know", 'declined'] },
      },
      'inconsistent',
      'must be "not applicable" unless the youth has other health insurance (1356.83(g)(55) is yes).',
    ),
    row(
      'conditional-not-applicable-given',
      { applies: { eq: 'yes' }, value: { eq: NA }, related: { eq: 'yes' } },
      'inconsistent',
      'cannot be "not applicable" when the answer it depends on is yes.',
    ),
    row(
      'does-not-apply',
      { applies: { eq: 'no' }, value: { ne: '' } },
      'inconsistent',
      'is reported although it does not apply to this youth (for example, outcomes of a youth who did not participate).',
    ),
    row('out-of-range', { listed: { eq: 'no' } }, 'invalid', 'is not one of the federal values.'),
    row(
      'baseline-early',
      { element: { eq: 35 }, survey: { eq: 'baseline' }, window: { eq: 'early' } },
      'inconsistent',
      "is before the youth's 17th birthday; the baseline survey follows the birthday (1356.82(a)(2)).",
    ),
    row(
      'baseline-late',
      { element: { eq: 35 }, survey: { eq: 'baseline' }, window: { eq: 'late' } },
      'inconsistent',
      "is more than the survey window after the youth's 17th birthday (1356.82(a)(2)).",
    ),
    row(
      'followup-outside',
      { element: { eq: 35 }, survey: { eq: 'followup' }, window: { eq: 'outside' } },
      'inconsistent',
      'is outside the report period of the follow-up birthday (1356.82(a)(3)).',
    ),
  ],
};
