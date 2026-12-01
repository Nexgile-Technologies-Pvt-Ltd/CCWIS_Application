import { iveDetermination } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { ageOn } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { IVE_TABLES } from '../eligibility.api.js';
import { countableAssetsCents, type DeemedIncomeResult, type Household } from './deemed-income.js';
import { DeemingCalculator } from './deeming-calculator.js';
import { type ClaimMonth, findingsOn, monthOutcome, monthStates } from './ive-claiming.js';
import { type Component, type Criterion, group, type IveParameters } from './ive-components.js';
import { evaluateInitial } from './ive-initial.js';
import { type Inherited, IveInherited, placementIn } from './ive-inherited.js';
import { annualPeriodOf, birthdayAt, findingWindow } from './ive-periods.js';
import { evaluateRedetermination } from './ive-redet.js';

type DeterminationRow = typeof iveDetermination.$inferSelect;
type Evaluation = {
  components: Component[];
  outcome: string;
  ruleRefs: string[];
  /** The outcome rule that matched and its citation (increment 170). */
  basis: { rule: string | null; citation: string };
  deemedIncome?: DeemedIncomeResult;
  /** Increment 188 (IVE-FC-33): the first period's months (initial determination, eligible only). */
  claimMonths?: ClaimMonth[] | null;
};

/**
 * Gathers the facts of a determination and evaluates it (initial or redetermination; increment 170:
 * the CJAMS criteria and components, and the outcome from `ive.foster-care-outcome` v2 or
 * `ive.redetermination-outcome`).
 */
@Injectable()
export class IveEvaluator {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    private readonly inherited: IveInherited,
    private readonly deeming: DeemingCalculator,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  async evaluate(tx: Tx, row: DeterminationRow): Promise<Evaluation> {
    const inh = await this.inherited.gather(tx, row);
    const worksheet = row.worksheetResponseId
      ? (await this.responses.get(tx, row.worksheetResponseId)).answers
      : null;
    const refs: string[] = [];
    const params = await this.parameters(tx, refs);
    if (row.periodNo > 0) return this.redetermination(tx, row, inh, worksheet, params, refs);

    // Increment 160: the household's deemed income; increment 170: and its assets.
    let deemedIncome: DeemedIncomeResult | undefined;
    if (row.household) {
      deemedIncome = await this.deeming.calculate(tx, row.household as Household);
      refs.push(...deemedIncome.ruleRefs);
    }
    // A worksheet saved before increment 170 (v2) entered the household size and income instead.
    let legacyMonthlyNeed: number | null = null;
    const size = Number(worksheet?.['householdSize'] ?? 0);
    if (size > 0 && !row.household) {
      const r = await this.defs.decide(tx, IVE_TABLES.needStandard, { householdSize: size });
      refs.push(`${r.tableKey}@v${r.tableVersion}`);
      legacyMonthlyNeed = Number(r.outputs[0]?.['monthlyNeed']);
    }
    const criteria = evaluateInitial(
      {
        removedOn: inh.removedOn,
        today: inh.today,
        manner: inh.facts.manner,
        safeHaven: inh.child.safeHaven,
        ageAtRemoval: inh.child.ageAtRemoval,
        usCitizen: inh.child.usCitizen,
        orders: inh.orders,
        worksheet,
        income: deemedIncome ?? null,
        assetsCents: countableAssetsCents((row.household as Household | null) ?? null),
        legacyMonthlyNeed,
        placement: placementIn(inh.placements, inh.removedOn, inh.exitOn ?? inh.today),
      },
      params,
    );
    const result = await this.outcome(tx, IVE_TABLES.outcome, criteria, refs);
    // Increment 188 (IVE-FC-33): the months of the first period, claimable from the court finding.
    const claimMonths = result.outcome.startsWith('eligible')
      ? await this.claimMonths(tx, inh, criteria, result.outcome, refs)
      : null;
    const withMonths = { ...result, ruleRefs: [...new Set(refs)], claimMonths };
    return deemedIncome ? { ...withMonths, deemedIncome } : withMonths;
  }

  private async claimMonths(
    tx: Tx,
    inh: Inherited,
    criteria: readonly Criterion[],
    outcome: string,
    refs: string[],
  ): Promise<ClaimMonth[]> {
    const states = monthStates(inh.removedOn, inh.exitOn, findingsOn(criteria));
    const decided = new Map<string, { claimable: boolean; reason: string }>();
    for (const state of new Set(states.map((s) => s.state))) {
      const r = await this.defs.decide(tx, IVE_TABLES.monthlyClaiming, { month: state });
      refs.push(`${r.tableKey}@v${r.tableVersion}`);
      decided.set(state, {
        claimable: r.outputs[0]?.['claimable'] !== false,
        reason: String(r.outputs[0]?.['reason'] ?? ''),
      });
    }
    return states.map(({ month, state }) => {
      const d = decided.get(state)!;
      return { month, claimable: d.claimable, outcome: monthOutcome(outcome, d.claimable), reason: d.reason };
    });
  }

  private async redetermination(
    tx: Tx,
    row: DeterminationRow,
    inh: Inherited,
    worksheet: Readonly<Record<string, unknown>> | null,
    params: IveParameters,
    refs: string[],
  ): Promise<Evaluation> {
    const [initial] = await tx.db
      .select()
      .from(iveDetermination)
      .where(
        and(
          eq(iveDetermination.removalEpisodeId, row.removalEpisodeId),
          eq(iveDetermination.type, row.type),
          eq(iveDetermination.periodNo, 0),
        ),
      );
    const periodStart = row.periodStart ?? inh.today;
    const periodEnd = row.periodEnd ?? inh.today;
    // A voluntary placement's findings come from its type (`ive.vpa-type`), recorded on the initial.
    let vpa: { finding180: string; laterFinding: string; from: string | null } | null = null;
    if (inh.facts.manner === 'voluntary' && initial?.worksheetResponseId) {
      const type = (await this.responses.get(tx, initial.worksheetResponseId)).answers['vpaType'];
      if (typeof type === 'string' && type) {
        const r = await this.defs.decide(tx, IVE_TABLES.vpaType, { vpaType: type });
        refs.push(`${r.tableKey}@v${r.tableVersion}`);
        const from = params.voluntaryFrom === 'agreement' ? (initial.vpaSignedOn ?? null) : inh.removedOn;
        vpa = {
          finding180: String(r.outputs[0]?.['finding180'] ?? 'best-interest'),
          laterFinding: String(r.outputs[0]?.['laterFinding'] ?? 'refpp'),
          from,
        };
      }
    }
    const criteria = evaluateRedetermination(
      {
        periodNo: row.periodNo,
        periodStart,
        periodEnd,
        ...(await this.courtWindow(tx, inh, { start: periodStart, end: periodEnd }, params, refs)),
        today: inh.today,
        removedOn: inh.removedOn,
        manner: inh.child.safeHaven ? 'court-ordered' : inh.facts.manner,
        initialOutcome: initial?.status === 'approved' ? initial.outcome : null,
        ageAtPeriodStart: inh.child.birthDate ? ageOn(inh.child.birthDate, periodStart) : null,
        orders: inh.orders.map((o) => ({ ...o })),
        worksheet,
        extensionCondition: row.extensionCondition,
        placement: placementIn(inh.placements, periodStart, periodEnd),
        vpa,
        lapseLabels: await this.lapseLabels(tx, worksheet),
      },
      params,
    );
    return this.outcome(tx, IVE_TABLES.redeterminationOutcome, criteria, refs);
  }

  /**
   * Increment 191 (IVE-FC-79): for a period split at the age-limit birthday, the yearly court finding
   * is looked for across the annual period, and a voluntary first period keeps its number.
   */
  private async courtWindow(
    tx: Tx,
    inh: Inherited,
    period: { start: string; end: string },
    params: IveParameters,
    refs: string[],
  ) {
    const kind = inh.facts.manner === 'voluntary' ? 'voluntary' : 'court-ordered';
    const r = await this.defs.decide(tx, IVE_TABLES.reviewPeriods, { removalKind: kind });
    refs.push(`${r.tableKey}@v${r.tableVersion}`);
    const annual = annualPeriodOf(
      inh.removedOn,
      Number(r.outputs[0]?.['firstPeriodDays'] ?? 0),
      period.start,
    );
    const split =
      params.ageLimitPeriod !== 'annual' && inh.child.birthDate
        ? birthdayAt(inh.child.birthDate, params.ageLimit)
        : null;
    const w = findingWindow(period, annual, split);
    return { findingFrom: w.start, findingTo: w.end, basePeriodNo: annual.periodNo };
  }

  /** Increment 183: the lapse type and kind as their code tables name them (no raw codes in messages). */
  private async lapseLabels(tx: Tx, w: Readonly<Record<string, unknown>> | null) {
    const label = (table: string, v: unknown) =>
      typeof v === 'string' && v ? this.codes.labelOf(tx, table, v) : Promise.resolve(null);
    return {
      type: await label('ive-lapse-type', w?.['lapseType']),
      kind: await label('ive-lapse-kind', w?.['lapseKind']),
    };
  }

  /** `ive.parameters` and `ive.settings` for the evaluation. */
  async parameters(tx: Tx, refs: string[]): Promise<IveParameters> {
    const param = async (key: string, fallback: number) => {
      const r = await this.defs.decide(tx, IVE_TABLES.parameters, { parameter: key });
      refs.push(`${r.tableKey}@v${r.tableVersion}`);
      const v = r.outputs[0]?.['value'];
      return v === undefined || v === null ? fallback : Number(v);
    };
    const value = async (setting: string) => {
      const r = await this.defs.decide(tx, IVE_TABLES.settings, { setting });
      refs.push(`${r.tableKey}@v${r.tableVersion}`);
      return String(r.outputs[0]?.['value'] ?? '');
    };
    return {
      assetLimit: await param('asset-limit', 10_000),
      ageLimit: await param('age-limit', 18),
      reasonableEffortsDays: await param('reasonable-efforts-days', 60),
      vpaDays: await param('vpa-days', 180),
      relativeMonths: await param('relative-months', 6),
      voluntaryFrom: (await value('voluntary-from')) === 'agreement' ? 'agreement' : 'removal',
      extensionAge: Number(await value('extension-age')) || 18,
      extensionConditions: (await value('extension-conditions')).split(',').filter(Boolean),
      safeHavenAfdc: (await value('safe-haven-afdc')) === 'evaluate' ? 'evaluate' : 'met',
      ageLimitPeriod: (await value('age-limit-period')) === 'annual' ? 'annual' : 'split',
    };
  }

  /** The outcome table with the criteria's values; the criteria shown under the CJAMS components. */
  private async outcome(tx: Tx, table: string, criteria: Criterion[], refs: string[]): Promise<Evaluation> {
    const inputs = Object.fromEntries(criteria.map((c) => [c.key, c.result]));
    const result = await this.defs.decide(tx, table, inputs);
    refs.push(`${result.tableKey}@v${result.tableVersion}`);
    return {
      components: group(criteria),
      outcome: String(result.outputs[0]?.['outcome'] ?? 'incomplete'),
      ruleRefs: [...new Set(refs)],
      basis: {
        rule: result.matchedRuleIds[0] ?? null,
        citation: String(result.outputs[0]?.['citation'] ?? ''),
      },
    };
  }
}
