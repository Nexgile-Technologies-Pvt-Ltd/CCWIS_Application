import { InvalidTransitionError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import {
  type RateCapRule,
  SUBSIDY_PARAMETER_SETTINGS,
  type SubsidyParameters,
  type SubsidyProgram,
} from './subsidy-rates.js';

/** Increment 271 (ADR-014): the subsidy model's decision tables and workflows. */
export const SUBSIDY_TABLES = {
  parameters: 'finance.subsidy-parameters',
  rateCap: 'finance.subsidy-rate-cap',
  agreementType: 'finance.subsidy-agreement-type',
} as const;

export const SUBSIDY_WORKFLOW_KEYS = {
  agreement: 'finance.subsidy-agreement',
  rate: 'finance.subsidy-rate',
  review: 'finance.subsidy-review',
  suspension: 'finance.subsidy-suspension',
  change: 'finance.subsidy-change',
} as const;

type Decide = Pick<DefinitionReader, 'decide'>;

/** Reads every `finance.subsidy-parameters` setting of the agency's table in force. */
export async function readSubsidyParameters(defs: Decide, tx: Tx): Promise<SubsidyParameters> {
  const entries = await Promise.all(
    (Object.entries(SUBSIDY_PARAMETER_SETTINGS) as [keyof SubsidyParameters, string][]).map(
      async ([field, setting]) => {
        const value = (await defs.decide(tx, SUBSIDY_TABLES.parameters, { setting })).outputs[0]?.['value'];
        if (typeof value !== 'number' || !Number.isFinite(value))
          throw new InvalidTransitionError(
            `The subsidy parameter "${setting}" is missing from ${SUBSIDY_TABLES.parameters}.`,
          );
        return [field, value] as const;
      },
    ),
  );
  const v = Object.fromEntries(entries) as Record<keyof SubsidyParameters, number>;
  return { ...v, partialMonthsOnly: v.partialMonthsOnly !== 0 };
}

/** What `finance.subsidy-rate-cap` answers for the program (Q10). */
export async function readRateCapRule(
  defs: Decide,
  tx: Tx,
  program: SubsidyProgram,
): Promise<RateCapRule & { capSource: string; tableVersion: number }> {
  const result = await defs.decide(tx, SUBSIDY_TABLES.rateCap, { program });
  const out = result.outputs[0];
  const aboveCap = out?.['aboveCap'];
  if (!out || (aboveCap !== 'refuse' && aboveCap !== 'state-office-approval'))
    throw new InvalidTransitionError(`${SUBSIDY_TABLES.rateCap} has no rule for ${program}.`);
  return {
    aboveCap,
    capSource: String(out['capSource'] ?? ''),
    message: String(out['message'] ?? ''),
    tableVersion: result.tableVersion,
  };
}

/** What `finance.subsidy-agreement-type` answers for an agreement type (program, Title IV-E, monthly). */
export async function readAgreementType(
  defs: Decide,
  tx: Tx,
  agreementType: string,
): Promise<{ program: SubsidyProgram; titleIvE: boolean; paysMonthly: boolean } | null> {
  const out = (await defs.decide(tx, SUBSIDY_TABLES.agreementType, { agreementType })).outputs[0];
  const program = out?.['program'];
  if (program !== 'guardianship' && program !== 'adoption') return null;
  return { program, titleIvE: out?.['titleIvE'] === true, paysMonthly: out?.['paysMonthly'] === true };
}
