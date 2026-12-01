import { ValidationError } from '@ccwis/contracts';
import type { iveDetermination } from '@ccwis/db';
import type { ClaimMonth } from './ive-claiming.js';
import type { Component } from './ive-components.js';
import { countableAssetsCents, type DeemedIncomeResult, dollars, type Household } from './deemed-income.js';

type Row = typeof iveDetermination.$inferSelect;

/**
 * Increment 188 (IVE-FC-62; FD 11 "Under the Component status, users can see 3 output worksheets",
 * img42, img1, img31, img18): the Deemed Income Worksheet, the Income Asset Worksheet and the Initial
 * Eligibility Determination Worksheet of an initial determination, built from what the determination
 * stored when it was determined (household, deemed income trace, components, outcome). The page lays
 * the content out for printing or saving as PDF; text only, no markup.
 */
export const IVE_REPORTS = {
  'deemed-income': 'Deemed Income Worksheet',
  'income-asset': 'Income Asset Worksheet',
  'initial-determination': 'Initial Eligibility Determination Worksheet',
} as const;
export type IveReportKey = keyof typeof IVE_REPORTS;

export interface ReportSection {
  readonly heading: string;
  readonly rows?: readonly { label: string; value: string }[];
  readonly table?: { columns: readonly string[]; rows: readonly (readonly string[])[] };
}
export interface IveReport {
  readonly key: IveReportKey;
  readonly title: string;
  readonly header: readonly { label: string; value: string }[];
  readonly sections: readonly ReportSection[];
}

export interface ReportFacts {
  readonly child: { name: string; personNumber: string; birthDate: string | null };
  readonly caseNumber: string;
  readonly removedOn: string;
  readonly manner: string;
  readonly generatedOn: string;
  readonly assetLimitCents: number;
  /** Code-table label of a value (the value itself when the table does not name it). */
  readonly label: (table: string, value: string | null | undefined) => Promise<string>;
}

const yesNo = (v: boolean | null) => (v === null ? 'Not tested' : v ? 'Met' : 'Not met');

export async function buildReport(key: IveReportKey, row: Row, f: ReportFacts): Promise<IveReport> {
  if (row.periodNo > 0)
    throw new ValidationError('The worksheets belong to the initial determination.', [
      { field: 'report', code: 'NOT_INITIAL', message: 'Open the initial determination for its worksheets' },
    ]);
  const header = [
    { label: 'Child name', value: f.child.name },
    { label: 'Client ID', value: f.child.personNumber },
    { label: 'Date of birth', value: f.child.birthDate ?? 'Not recorded' },
    { label: 'Case number', value: f.caseNumber },
    { label: 'Removal date', value: f.removedOn },
    { label: 'Type of removal', value: await f.label('removal-manner', f.manner) },
    { label: 'Printed on', value: f.generatedOn },
  ];
  const sections =
    key === 'deemed-income'
      ? deemed(row.deemedIncome as DeemedIncomeResult | null)
      : key === 'income-asset'
        ? await incomeAsset(row.household as Household | null, f)
        : await initial(row, f);
  return { key, title: IVE_REPORTS[key], header, sections };
}

function deemed(d: DeemedIncomeResult | null): ReportSection[] {
  if (!d)
    return [{ heading: 'Deemed income', rows: [{ label: 'Status', value: 'No household recorded yet' }] }];
  return [
    {
      heading: 'Deemed income',
      rows: [
        { label: 'AFDC eligibility month', value: d.month },
        { label: 'Assistance unit size', value: String(d.unitSize) },
        { label: 'Gross income', value: dollars(d.grossIncomeCents) },
        { label: 'Gross income limit', value: d.grossLimitCents === null ? '—' : dollars(d.grossLimitCents) },
        { label: 'Gross income test', value: yesNo(d.grossTestMet) },
        { label: 'Deemed income', value: dollars(d.deemedIncomeCents) },
        { label: 'Countable income', value: dollars(d.countableIncomeCents) },
        { label: 'Need standard', value: d.needStandardCents === null ? '—' : dollars(d.needStandardCents) },
        { label: 'Need standard test', value: yesNo(d.incomeTestMet) },
      ],
    },
    {
      heading: 'Household members',
      table: {
        columns: ['Member', 'Treatment', 'Gross earned', 'Gross unearned', 'To the unit'],
        rows: d.members.map((m) => [
          m.label,
          m.treatment,
          dollars(m.grossEarnedCents),
          dollars(m.grossUnearnedCents),
          dollars(m.toUnitCents),
        ]),
      },
    },
    {
      heading: 'Calculation',
      table: {
        columns: ['Member', 'Step', 'Amount', 'Rule'],
        rows: d.trace.map((t) => [t.member ?? 'Unit', t.label, dollars(t.amountCents), t.ref]),
      },
    },
    { heading: 'Rules used', rows: [{ label: 'Tables', value: d.ruleRefs.join(', ') }] },
  ];
}

async function incomeAsset(h: Household | null, f: ReportFacts): Promise<ReportSection[]> {
  if (!h) return [{ heading: 'Household', rows: [{ label: 'Status', value: 'No household recorded yet' }] }];
  const incomes: string[][] = [];
  const assets: string[][] = [];
  for (const m of h.members) {
    for (const i of m.incomes)
      incomes.push([
        m.label,
        await f.label('income-source', i.source),
        i.earned ? 'Earned' : 'Unearned',
        await f.label('income-frequency', i.frequency),
        dollars(i.amountCents),
        await f.label('ive-income-verification', i.verification),
        i.disregard ? 'Disregarded' : 'Counted',
      ]);
    for (const a of m.assets ?? [])
      assets.push([
        m.label,
        await f.label('ive-asset-type', a.type),
        dollars(a.marketValueCents),
        a.amountOwedCents == null ? '—' : dollars(a.amountOwedCents),
        await f.label('ive-income-verification', a.verification),
        a.disregard ? 'Disregarded' : 'Counted',
      ]);
  }
  const countable = countableAssetsCents(h) ?? 0;
  return [
    {
      heading: 'Household members',
      table: {
        columns: ['Member', 'Role', 'In the assistance unit'],
        rows: await Promise.all(
          h.members.map(async (m) => [
            m.label,
            await f.label('afdc-member-role', m.role),
            m.inUnit ? 'Yes' : 'No',
          ]),
        ),
      },
    },
    {
      heading: 'Income',
      table: {
        columns: ['Member', 'Source', 'Type', 'Frequency', 'Amount', 'Verification', 'Counted'],
        rows: incomes,
      },
    },
    {
      heading: 'Assets',
      table: {
        columns: ['Member', 'Asset type', 'Market value', 'Amount owed', 'Verification', 'Counted'],
        rows: assets,
      },
    },
    {
      heading: 'Asset test',
      rows: [
        { label: 'AFDC eligibility month', value: h.month },
        { label: 'Countable assets', value: dollars(countable) },
        { label: 'Asset allowance', value: dollars(f.assetLimitCents) },
        { label: 'Result', value: countable > f.assetLimitCents ? 'Not met' : 'Met' },
      ],
    },
  ];
}

async function initial(row: Row, f: ReportFacts): Promise<ReportSection[]> {
  const components = (row.components ?? []) as Component[];
  const months = (row.claimMonths ?? []) as ClaimMonth[];
  const basis = row.outcomeBasis as { rule: string | null; citation: string } | null;
  const sections: ReportSection[] = [
    {
      heading: 'Eligibility decision',
      rows: [
        {
          label: 'Eligible status',
          value: row.outcome ? await f.label('ive-outcome', row.outcome) : 'Pending',
        },
        { label: 'Determined on', value: row.determinedAt?.toISOString().slice(0, 10) ?? 'Not determined' },
        { label: 'Outcome rule', value: basis ? `${basis.rule ?? '—'}: ${basis.citation}` : '—' },
        { label: 'IV-E Specialist signed on', value: row.specialistSignedOn ?? '—' },
        { label: 'IV-E Supervisor signed on', value: row.supervisorSignedOn ?? '—' },
      ],
    },
    {
      heading: 'Component status',
      table: {
        columns: ['Component', 'Status', 'Rule message'],
        rows: components.flatMap((c) =>
          (c.messages?.length ? c.messages : [{ label: c.label, result: c.result, reason: c.reason }]).map(
            (m, i) => [i === 0 ? c.label : '', m.result.toUpperCase(), `${m.label}: ${m.reason}`],
          ),
        ),
      },
    },
  ];
  if (months.length)
    sections.push({
      heading: 'Reimbursability by month',
      table: {
        columns: ['Month', 'Claimable', 'Reason'],
        rows: months.map((m) => [m.month, m.claimable ? 'Yes' : 'No', m.reason]),
      },
    });
  if (row.narrative)
    sections.push({ heading: 'Narrative', rows: [{ label: 'Narrative', value: row.narrative }] });
  return sections;
}
