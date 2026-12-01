import { ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { ageOn } from '../../person/person.api.js';

export interface CandidacyFields {
  readonly track: string;
  readonly candidate: boolean;
  readonly determinedOn: string;
  readonly criteria: readonly string[];
  readonly ebpReferral: boolean;
  readonly ebpUtilization?: string | null | undefined;
  readonly ebpReason?: string | null | undefined;
  readonly familyFirstAttested: boolean;
}

/** The CJAMS validation texts where the video shows them; the rest follow the field labels. */
const REQUIRED = {
  criteria: 'Select the candidacy determination criteria.',
  ebpUtilization: 'Select the EBP utilization.',
  ebpReason: 'Select the reason the EBP was not utilized.',
} as const;

/**
 * Increment 151 (CJAMS candidacy grid, v3 28m00s–28m20s): which candidacy fields are required comes
 * from casework.candidacy-required — the criteria always, EBP Utilization? when a referral was made,
 * its Reason when the EBP was not utilized. A field the answers do not call for is cleared, so a
 * "No" referral never keeps a utilization.
 */
export async function candidacyValues(tx: Tx, defs: DefinitionReader, input: CandidacyFields) {
  const rule =
    (
      await defs.decide(tx, 'casework.candidacy-required', {
        ebpReferral: input.ebpReferral,
        ebpUtilization: input.ebpUtilization ?? null,
      })
    ).outputs[0] ?? {};
  const present = {
    criteria: input.criteria.length > 0,
    ebpUtilization: Boolean(input.ebpUtilization),
    ebpReason: Boolean(input.ebpReason),
  };
  const details = (Object.keys(REQUIRED) as (keyof typeof REQUIRED)[])
    .filter((k) => rule[k] === true && !present[k])
    .map((k) => ({ field: k, code: 'REQUIRED', message: REQUIRED[k] }));
  if (details.length) throw new ValidationError('Complete the candidacy determination.', details);
  return {
    ...input,
    criteria: [...input.criteria],
    ebpUtilization: rule['ebpUtilization'] === true ? (input.ebpUtilization ?? null) : null,
    ebpReason: rule['ebpReason'] === true ? (input.ebpReason ?? null) : null,
  };
}

/**
 * Increment 236 (B12 "Youth Not Eligibility based on Age"; OOH-38 "eligible by age"): the EBP reason
 * casework.candidacy-age-reason gives a child born on `birthDate`, on `on`; '' when none applies.
 */
export async function ageReason(
  tx: Tx,
  defs: DefinitionReader,
  birthDate: string | null | undefined,
  on: string,
): Promise<string> {
  const age = birthDate ? ageOn(birthDate, on) : null;
  const rule = (await defs.decide(tx, 'casework.candidacy-age-reason', { age })).outputs[0];
  return String(rule?.['ebpReason'] ?? '');
}
