import type { SubsidySignature, SubsidySignatures } from '@ccwis/db';
import type { ErrorDetail } from '@ccwis/contracts';

/**
 * Increment 274 (GAP1-33…1-36, GAP1-47; defect D2): the guardianship agreement's submit guards of
 * workflow `finance.subsidy-agreement`, pure. Each guard key is a workflow guard; a guard fails with
 * one detail per field, so the page shows each message under its own field.
 *
 * - `required-fields`: the agreement type (one of the program's types), the end date (the child's
 *   18th birthday, from the date of birth) and the finalization checklist answered;
 * - `signer-dates`: guardian one's and the director's or designee's signature dates;
 * - `signatures`: guardian one's and the director's or designee's signatures ("Please add a
 *   signature.").
 */
export type Signer = 'signer1' | 'signer2' | 'director';
export const SIGNERS: readonly Signer[] = ['signer1', 'signer2', 'director'];
export const REQUIRED_SIGNERS: readonly Signer[] = ['signer1', 'director'];
export const SIGNATURE_MESSAGE = 'Please add a signature.';
export const AGREEMENT_GUARDS = ['required-fields', 'signer-dates', 'signatures'] as const;
export type AgreementGuard = (typeof AGREEMENT_GUARDS)[number];

/** What a signature pad or typed name sends: a drawn PNG or a typed name; null clears it. */
export interface SignatureInput {
  readonly method: 'drawn' | 'typed';
  readonly dataUrl?: string | undefined;
  readonly typedName?: string | undefined;
}

export interface AgreementFacts {
  readonly agreementType: string | null;
  readonly endOn: string | null;
  readonly signer1SignedOn: string | null;
  readonly directorSignedOn: string | null;
  readonly signatures: SubsidySignatures;
}

export interface GuardProblem extends ErrorDetail {
  readonly guard: AgreementGuard;
}

const LABEL: Readonly<Record<Signer, string>> = {
  signer1: 'guardian one',
  signer2: 'guardian two',
  director: 'the director or designee',
};

/** Whether a stored signature holds a drawing or a typed name. */
export function signed(s: SubsidySignature | undefined): boolean {
  return Boolean(s && ((s.dataUrl ?? '').length > 0 || (s.typedName ?? '').trim().length > 0));
}

/**
 * Every guard problem of the agreement. `typeAllowed` says whether the type is one of the program's
 * (`finance.subsidy-agreement-type`); `checklist` holds the finalization checklist's problems
 * (`validateResponse` of `finance.gap-finalization-checklist`), with their fields.
 */
export function agreementProblems(
  a: AgreementFacts,
  typeAllowed: boolean,
  checklist: readonly ErrorDetail[],
): GuardProblem[] {
  const out: GuardProblem[] = [];
  const add = (guard: AgreementGuard, field: string, code: string, message: string) =>
    out.push({ guard, field, code, message });
  if (!a.agreementType) add('required-fields', 'agreementType', 'REQUIRED', 'Choose the agreement type.');
  else if (!typeAllowed)
    add('required-fields', 'agreementType', 'INVALID', 'This agreement type is not for guardianship.');
  if (!a.endOn)
    add(
      'required-fields',
      'endOn',
      'REQUIRED',
      "Record the child's date of birth: the end date is the 18th birthday.",
    );
  for (const p of checklist)
    out.push({ guard: 'required-fields', field: `checklist.${p.field}`, code: p.code, message: p.message });
  if (!a.signer1SignedOn)
    add('signer-dates', 'signer1SignedOn', 'REQUIRED', "Enter guardian one's signature date.");
  if (!a.directorSignedOn)
    add('signer-dates', 'directorSignedOn', 'REQUIRED', "Enter the director's or designee's signature date.");
  for (const s of REQUIRED_SIGNERS)
    if (!signed(a.signatures[s]))
      add('signatures', `signatures.${s}`, 'SIGNATURE_REQUIRED', SIGNATURE_MESSAGE);
  return out;
}

/** The completion criteria the page lists: one line per guard, met or not. */
export function completionCriteria(problems: readonly GuardProblem[]) {
  const failing = (g: AgreementGuard) => problems.filter((p) => p.guard === g);
  const line = (key: AgreementGuard, label: string) => {
    const f = failing(key);
    return { key, label, met: f.length === 0, detail: f.length ? f.map((p) => p.message).join(' ') : 'Done' };
  };
  return [
    line('required-fields', 'Agreement type, end date and finalization checklist'),
    line('signer-dates', 'Signature dates of guardian one and the director or designee'),
    line('signatures', 'Signatures of guardian one and the director or designee'),
  ];
}

const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
/** About 300 kB of PNG: a signature pad's drawing is far smaller. */
export const MAX_SIGNATURE_LENGTH = 400_000;

/**
 * The signatures after a save: a signer left out keeps its signature, null clears it, and a new one
 * is stamped with when and by whom it was captured (the server's clock and session, PR1).
 */
export function mergeSignatures(
  current: SubsidySignatures,
  input: Partial<Record<Signer, SignatureInput | null>> | undefined,
  capturedAt: string,
  capturedBy: string,
  // Increment 282: the adoption agreement names its signers (adoptive parent 1, …).
  labels: Readonly<Record<Signer, string>> = LABEL,
): { signatures: SubsidySignatures; problems: ErrorDetail[] } {
  const next: Record<string, SubsidySignature> = { ...current };
  const problems: ErrorDetail[] = [];
  for (const s of SIGNERS) {
    if (!input || !(s in input)) continue;
    const v = input[s];
    if (v === null || v === undefined) {
      delete next[s];
      continue;
    }
    const same = current[s];
    if (v.method === 'drawn') {
      const dataUrl = v.dataUrl ?? '';
      if (!PNG.test(dataUrl) || dataUrl.length > MAX_SIGNATURE_LENGTH) {
        problems.push({
          field: `signatures.${s}`,
          code: 'INVALID',
          message: `The signature of ${labels[s]} could not be read.`,
        });
        continue;
      }
      if (same?.dataUrl === dataUrl) continue;
      next[s] = { method: 'drawn', dataUrl, capturedAt, capturedBy };
    } else {
      const typedName = (v.typedName ?? '').trim();
      if (typedName.length < 2 || typedName.length > 200) {
        problems.push({
          field: `signatures.${s}`,
          code: 'INVALID',
          message: `Type the full name of ${labels[s]}.`,
        });
        continue;
      }
      if (same?.typedName === typedName) continue;
      next[s] = { method: 'typed', typedName, capturedAt, capturedBy };
    }
  }
  return { signatures: next, problems };
}
