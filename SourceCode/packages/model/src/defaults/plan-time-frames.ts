import type { DecisionRule, DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 239 (out-of-home spec OOH-45; gap brief Q-A5), reused by 240 (OOH-47, the youth
 * transition plan): the time frames a case plan or youth transition plan version covers. The
 * first is the first 60 days after the removal, then 6-month periods (Q-A5 default, to confirm).
 *
 * Input `plan` (`case-plan` | `transition-plan`); hit policy COLLECT. The product rows apply to
 * both plans (`any`); an agency may add rows for one plan only.
 *
 * Outputs:
 * - `frame`: the permanent key stored on the version;
 * - `label`: what the time-frame list shows;
 * - `order`: its place in the list;
 * - `fromDay`, `toDay`: the period in days after the removal date (day 0), both inclusive;
 *   `toDay` null = open-ended.
 */
type Row = {
  readonly frame: string;
  readonly label: string;
  readonly fromDay: number;
  readonly toDay: number | null;
};

const ROWS: readonly Row[] = [
  { frame: '0-60-days', label: '0–60 days', fromDay: 0, toDay: 60 },
  { frame: '61-days-6-months', label: '61 days – 6 months', fromDay: 61, toDay: 182 },
  { frame: '6-12-months', label: '6–12 months', fromDay: 183, toDay: 365 },
  { frame: '12-18-months', label: '12–18 months', fromDay: 366, toDay: 547 },
  { frame: '18-24-months', label: '18–24 months', fromDay: 548, toDay: 730 },
  { frame: '24-30-months', label: '24–30 months', fromDay: 731, toDay: 912 },
  { frame: '30-36-months', label: '30–36 months', fromDay: 913, toDay: 1095 },
  { frame: 'over-36-months', label: 'Over 36 months', fromDay: 1096, toDay: null },
];

const rules: DecisionRule[] = ROWS.map((r, i) => ({
  id: r.frame,
  when: [{ any: true }],
  then: { frame: r.frame, label: r.label, order: i + 1, fromDay: r.fromDay, toDay: r.toDay },
}));

export const PLAN_TIME_FRAMES: DecisionTable = {
  key: 'casework.plan-time-frame',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['plan'],
  outputs: ['frame', 'label', 'order', 'fromDay', 'toDay'],
  rules,
};

export const PLAN_TIME_FRAME_RULES: readonly DecisionTable[] = [PLAN_TIME_FRAMES];
