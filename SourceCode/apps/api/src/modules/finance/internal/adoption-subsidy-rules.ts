import type { ErrorDetail } from '@ccwis/contracts';
import type { SubsidySignatures } from '@ccwis/db';
import { type AgreementGuard, type GuardProblem, signed } from './subsidy-agreement-rules.js';

/**
 * Increment 282 (ADP3-23…3-30; defect D7): the adoption subsidy agreement's submit guards of workflow
 * `finance.subsidy-agreement` (the same guard keys as the guardianship agreement of 274), pure:
 *
 * - `required-fields`: the start date (the first payment day), the end date (the child's 18th
 *   birthday), the assistance agreement type (one of the adoption types), the adoptive parent's
 *   provider and "Child placed by" (required; the video let it go blank, D7);
 * - `signer-dates`: adoptive parent 1's and the director's or designee's signature dates;
 * - `signatures`: adoptive parent 1's and the director's or designee's signatures.
 *
 * Adoptive parent 2 signs when there is one; the date and signature are not required (ADP3-26).
 */
export interface AdoptionAgreementFacts {
  readonly agreementType: string | null;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly provider1RefId: string | null;
  readonly placedBy: string | null;
  readonly signer1SignedOn: string | null;
  readonly directorSignedOn: string | null;
  readonly signatures: SubsidySignatures;
}

/** The labels of the three signers on the adoption agreement (generic: the agency's director). */
export const ADOPTION_SIGNER_LABELS = {
  signer1: 'adoptive parent 1',
  signer2: 'adoptive parent 2',
  director: 'the director or designee',
} as const;

export const ADOPTION_SIGNATURE_MESSAGE = 'Please add a signature.';

export function adoptionAgreementProblems(a: AdoptionAgreementFacts, typeAllowed: boolean): GuardProblem[] {
  const out: GuardProblem[] = [];
  const add = (guard: AgreementGuard, field: string, code: string, message: string) =>
    out.push({ guard, field, code, message });
  if (!a.startOn)
    add('required-fields', 'startOn', 'REQUIRED', 'Enter the start date: the first day of the payment.');
  if (!a.endOn)
    add(
      'required-fields',
      'endOn',
      'REQUIRED',
      "Record the child's date of birth: the end date is the 18th birthday.",
    );
  if (!a.agreementType)
    add('required-fields', 'agreementType', 'REQUIRED', 'Choose the assistance agreement type.');
  else if (!typeAllowed)
    add('required-fields', 'agreementType', 'INVALID', 'This agreement type is not for adoption.');
  if (!a.provider1RefId)
    add('required-fields', 'provider1RefId', 'REQUIRED', "Search and choose the adoptive parents' provider.");
  if (!a.placedBy) add('required-fields', 'placedBy', 'REQUIRED', 'Choose who placed the child.');
  if (!a.signer1SignedOn)
    add(
      'signer-dates',
      'signer1SignedOn',
      'REQUIRED',
      'Please enter a valid adoptive parent 1 signature date.',
    );
  if (!a.directorSignedOn)
    add(
      'signer-dates',
      'directorSignedOn',
      'REQUIRED',
      'Please enter a valid director or designee signature date.',
    );
  for (const s of ['signer1', 'director'] as const)
    if (!signed(a.signatures[s]))
      add('signatures', `signatures.${s}`, 'SIGNATURE_REQUIRED', ADOPTION_SIGNATURE_MESSAGE);
  return out;
}

/** The completion criteria the stop lists: one line per guard, met or not. */
export function adoptionCompletionCriteria(problems: readonly GuardProblem[]) {
  const line = (key: AgreementGuard, label: string) => {
    const f = problems.filter((p) => p.guard === key);
    return { key, label, met: f.length === 0, detail: f.length ? f.map((p) => p.message).join(' ') : 'Done' };
  };
  return [
    line('required-fields', 'Start and end dates, agreement type, adoptive parents and child placed by'),
    line('signer-dates', 'Signature dates of adoptive parent 1 and the director or designee'),
    line('signatures', 'Signatures of adoptive parent 1 and the director or designee'),
  ];
}

/**
 * The checks of a save (a draft may be incomplete; wrong values are refused): signature dates and
 * the offer accepted date not in the future, the start date not after the end date.
 */
export function adoptionTermProblems(
  t: {
    readonly startOn?: string | null | undefined;
    readonly offerAcceptedOn?: string | null | undefined;
    readonly signer1SignedOn?: string | null | undefined;
    readonly signer2SignedOn?: string | null | undefined;
    readonly directorSignedOn?: string | null | undefined;
  },
  endOn: string | null,
  today: string,
): ErrorDetail[] {
  const out: ErrorDetail[] = [];
  for (const f of ['signer1SignedOn', 'signer2SignedOn', 'directorSignedOn', 'offerAcceptedOn'] as const)
    if ((t[f] ?? '') > today)
      out.push({ field: f, code: 'IN_FUTURE', message: 'The date cannot be in the future.' });
  if (t.startOn && endOn && t.startOn > endOn)
    out.push({
      field: 'startOn',
      code: 'AFTER_END',
      message: "The start date cannot be after the end date (the child's 18th birthday).",
    });
  return out;
}
