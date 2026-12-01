import { calendarDateIn } from '@ccwis/contracts';
import type { FormResponse } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { ageOn, type PersonDirectory } from '../../person/person.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

export interface ScreeningInputs {
  readonly immediateCriteria: readonly string[];
  readonly childFatality: boolean;
  readonly allegationTypes: readonly string[];
  readonly victimPersonIds: readonly string[];
  /** Increment 85: the SDM screening answers (null: the tool was not completed). */
  readonly sdmAnswers?: FormResponse | null;
}

export interface ScreeningResult {
  readonly responseHours: number;
  /** Pathway code from the screening table, e.g. ir, ar or roh (configurable). */
  readonly pathway: string;
  /** Every allegation is risk of harm (decides whether the non-CPS pathway may be used). */
  readonly onlyRiskOfHarm: boolean;
  /** e.g. `cps-ir.screening-response@v1#abuse`: table, version and rule that decided (PR5). */
  readonly ruleRef: string;
  readonly reasons: readonly string[];
  /** screen-in, screen-out or non-cps (screening-recommendation code table). */
  readonly recommendation: string;
}

/** What the marked SDM items add up to (cps-ir.sdm-item: the highest-ranked effect wins). */
async function sdmFacts(tx: Tx, rules: DefinitionReader, answers: FormResponse | null | undefined) {
  if (!answers)
    return {
      sdm: 'not-done',
      sdmHours: 999,
      pathwayIr: false,
      screenInOverride: false,
      screenOutOverride: false,
    };
  const marked = Object.entries(answers)
    .filter(([, v]) => v === true)
    .map(([k]) => k);
  // Chosen options are keyed field=value (e.g. traffickingType=sex, providerSetting=group-home).
  for (const [k, v] of Object.entries(answers)) if (typeof v === 'string' && v) marked.push(`${k}=${v}`);
  // Increment 97: a reason list (multiselect) counts as marked when any reason is chosen.
  for (const [k, v] of Object.entries(answers)) if (Array.isArray(v) && v.length) marked.push(k);
  let best = { effect: 'none', rank: 0 };
  let sdmHours = 999;
  let screenInOverride = false;
  let pathwayIr = false;
  let screenOutOverride = false;
  for (const item of marked) {
    const out = (await rules.decide(tx, 'cps-ir.sdm-item', { item })).outputs[0] ?? {};
    const effect = String(out['effect'] ?? 'none');
    const rank = Number(out['rank'] ?? 0);
    if (effect === 'screen-in-override') screenInOverride = true;
    if (effect === 'screen-out-override') screenOutOverride = true;
    if (effect === 'pathway-ir') pathwayIr = true;
    if (rank > 0) sdmHours = Math.min(sdmHours, Number(out['hours'] ?? 999));
    if (rank > best.rank) best = { effect, rank };
  }
  return { sdm: best.effect, sdmHours, pathwayIr, screenInOverride, screenOutOverride };
}

const SDM_REASONS: Record<string, string> = {
  ir: 'Screening tool: an investigative response factor is marked',
  ar: 'Screening tool: maltreatment marked with no investigative response factor',
  roh: 'Screening tool: only risk of harm marked: non-CPS services',
  sen: 'Screening tool: substance-exposed newborn: accepted as non-CPS',
  none: 'Screening tool: no maltreatment item marked',
};

/**
 * Screening recommendation from decision tables (product defaults stand in for a licensed SDM
 * instrument, P2-Q4). The same tables are what an agency changes; nothing here is hard-coded.
 */
export async function screen(
  tx: Tx,
  rules: DefinitionReader,
  persons: PersonDirectory,
  inputs: ScreeningInputs,
  timeZone: string,
  /** The purpose's screening table (intake.report-workflow), e.g. ROA-CPS has its own. */
  tableKey = 'cps-ir.screening-response',
): Promise<ScreeningResult> {
  const categories = await Promise.all(
    inputs.allegationTypes.map(
      async (type) =>
        (await rules.decide(tx, 'cps-ir.maltreatment-category', { type })).outputs[0]?.['category'],
    ),
  );
  const today = calendarDateIn(tx.now, timeZone);
  const victims = await persons.summaries(tx, inputs.victimPersonIds);
  const ages = victims.filter((v) => v.birthDate).map((v) => ageOn(v.birthDate ?? today, today));
  const youngestAge = ages.length ? Math.min(...ages) : 99;
  const facts = {
    immediate: inputs.immediateCriteria.length > 0,
    fatality: inputs.childFatality,
    hasAbuse: categories.includes('abuse'),
    youngestAge,
    onlyRiskOfHarm: categories.length > 0 && categories.every((c) => c === 'risk-of-harm'),
    ...(await sdmFacts(tx, rules, inputs.sdmAnswers)),
  };
  const result = await rules.decide(tx, tableKey, facts);
  const out = result.outputs[0] ?? { responseHours: 120, pathway: 'ar' };
  const reasons = [
    facts.immediate ? 'Immediate response criteria selected' : null,
    facts.fatality ? 'Child fatality or near fatality' : null,
    facts.hasAbuse ? 'Abuse alleged' : null,
    youngestAge < 1 ? 'Alleged victim under 1 year' : null,
    facts.onlyRiskOfHarm ? 'Only risk of harm alleged: non-CPS service case' : null,
    SDM_REASONS[facts.sdm] ?? null,
    facts.screenInOverride ? 'Screening tool: screen-in override marked' : null,
    facts.pathwayIr ? 'Screening tool CPS response type: a criterion for an investigation is marked' : null,
    facts.screenOutOverride ? 'Screening tool: screen-out override marked' : null,
  ].filter((r): r is string => r !== null);
  return {
    responseHours: Number(out['responseHours']),
    pathway: String(out['pathway'] ?? 'ar'),
    onlyRiskOfHarm: facts.onlyRiskOfHarm,
    ruleRef: `${result.tableKey}@v${result.tableVersion}#${result.matchedRuleIds[0] ?? 'none'}`,
    reasons: reasons.length ? reasons : ['No severity factors: default response time'],
    recommendation: String(out['recommendation'] ?? 'screen-in'),
  };
}
