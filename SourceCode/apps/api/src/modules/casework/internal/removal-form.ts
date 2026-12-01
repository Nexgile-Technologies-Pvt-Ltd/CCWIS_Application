import { z } from 'zod';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { members } from './casework.store.js';
import { fieldError, parseInstant } from './removal.store.js';

/**
 * Increment 176: the CJAMS Child Removal form (FD 15 ¶129-142, img23; MAP r127-214). The parts the
 * earlier form did not have are optional in the API, so integrations keep working; the screen asks
 * every field CJAMS marks required. What is given is checked here.
 */
const code = z.string().trim().min(1).max(64);
const text = (max = 4000) => z.string().trim().max(max);
const day = z.string().date();
const yesNo = z.enum(['yes', 'no']);
const yesNoUnknown = z.enum(['yes', 'no', 'unknown']);
/** Increment 242: the diagnosed answers taken before the B4 list (code table disability-diagnosed). */
const LEGACY_DIAGNOSED: readonly string[] = yesNoUnknown.options;
/** Increment 242 (B4): the diagnosed answer that resets every item to No. */
export const NONE_APPLY = 'none-apply';
/** Increment 242 (B4, PR5): which efforts answers ask the reason for not making efforts. */
const EFFORTS_REASON = 'casework.reasonable-efforts-reason';

export const RemovedFromBody = z.object({
  primaryCaregiverPersonId: z.string().uuid().optional(),
  primaryAddress: text(500).optional(),
  primaryAddressVerified: z.boolean().optional(),
  childAddressSameAsPrimary: yesNo.optional(),
  secondaryCaregiverPersonId: z.string().uuid().optional(),
  secondaryAddress: text(500).optional(),
  secondaryAddressVerified: z.boolean().optional(),
  physicalAddress: text(500).optional(),
  physicalAddressVerified: z.boolean().optional(),
});
export const DisabilityDetailBody = z.object({
  permanentlyDisabled: z.boolean().optional(),
  startDateUnknown: z.boolean().optional(),
  /** Existing Condition | Previous Condition | Does not Apply (MAP r203-205). */
  status: z.enum(['existing', 'previous', 'does-not-apply']),
  startOn: day.optional(),
  endOn: day.optional(),
  evaluatedOn: day.optional(),
  evaluator: text(200).optional(),
  hygiene: code.optional(),
  specialNeeds: code.optional(),
  comments: text().optional(),
});
export const RemovalCjamsBody = z.object({
  placedOnEntry: code.optional(),
  circumstanceAnswers: z.record(code, z.enum(['applies', 'does-not-apply'])).optional(),
  removedFrom: RemovedFromBody.optional(),
  efforts: z
    .object({
      factor: code.optional(),
      reasonableEfforts: code.optional(),
      noEffortsReason: text().optional(),
      /** Increment 242 (B4): Factors at Removal is text. */
      factors: text().optional(),
      /** Increment 242 (B4): the reasonable efforts made, a multi-select (code table reasonable-efforts). */
      made: z.array(code).max(40).optional(),
      /** Increment 242 (B4): "Reason for not making reasonable efforts*" (code table no-efforts-reason). */
      reasonNotMade: code.optional(),
    })
    .optional(),
  justification: text().optional(),
  disability: z
    .object({
      /**
       * Increment 242 (B4): code table `disability-diagnosed` (select-disability, none-apply). The
       * earlier yes / no / unknown answers are still taken from integrations.
       */
      diagnosed: z.union([yesNoUnknown, code]).optional(),
      conditions: z.record(code, yesNoUnknown).default({}),
      details: z.record(code, DisabilityDetailBody).default({}),
    })
    .optional(),
  shelterAuthorization: z
    .object({ completed: yesNo, completedBy: z.enum(['manual', 'system']).optional() })
    .optional(),
});
export type RemovalCjams = z.infer<typeof RemovalCjamsBody>;

export interface RemovalInput extends RemovalCjams {
  readonly childPersonId: string;
  readonly removedAt: string;
  readonly manner: string;
  /** The circumstances that apply; derived from circumstanceAnswers when those are given. */
  readonly reasons?: readonly string[] | undefined;
  readonly caretakerStructure?: string | undefined;
  /**
   * Increment 242 (B4): optional; the service reads it from the child's open Court legal custody
   * record (`casework.removal-legal-custody`) when it is not given.
   */
  readonly legalCustody?: string | undefined;
  readonly circumstances: string;
  /** Why the removal goes ahead without an unsafe safety decision (Q8-4). */
  readonly noUnsafeReason?: string | undefined;
  /** AFCARS 1355.44(d)(3) (increment 34): code value (removal-environment). */
  readonly environmentAtRemoval?: string | undefined;
}

/** The circumstances answered Applies, or the reasons given directly (earlier clients). */
export function applyingReasons(input: RemovalInput): string[] {
  if (input.circumstanceAnswers)
    return Object.entries(input.circumstanceAnswers)
      .filter(([, a]) => a === 'applies')
      .map(([k]) => k);
  return [...new Set(input.reasons ?? [])];
}

/** Checks a removal's fields against the case, the clock and the code tables. */
export async function validateRemoval(
  tx: Tx,
  codes: CodeTableReader,
  caseId: string,
  input: RemovalInput,
  /** Increment 242: the decision tables (the conditional efforts reason). */
  defs?: Pick<DefinitionReader, 'decide'>,
): Promise<void> {
  const people = await members(tx, caseId);
  const child = people.find((p) => p.personId === input.childPersonId);
  if (!child || !child.roles.includes('child'))
    throw fieldError('childPersonId', 'NOT_A_CHILD', 'Choose a child who is a member of this case.');
  const removedAt = parseInstant(input.removedAt, 'removedAt');
  if (removedAt > tx.now) throw fieldError('removedAt', 'IN_FUTURE', 'The removal cannot be in the future.');
  const reasons = applyingReasons(input);
  if (!input.circumstanceAnswers && reasons.length === 0)
    throw fieldError('reasons', 'REQUIRED', 'Choose at least one circumstance at removal.');
  if (input.circumstanceAnswers && reasons.length === 0)
    throw fieldError('circumstanceAnswers', 'NONE_APPLIES', 'At least one circumstance must apply.');
  const from = input.removedFrom;
  for (const [field, id] of [
    ['removedFrom.primaryCaregiverPersonId', from?.primaryCaregiverPersonId],
    ['removedFrom.secondaryCaregiverPersonId', from?.secondaryCaregiverPersonId],
  ] as const)
    if (id && (id === input.childPersonId || !people.some((p) => p.personId === id)))
      throw fieldError(field, 'NOT_A_CAREGIVER', 'Choose a caregiver who is a member of this case.');
  if (from?.primaryCaregiverPersonId && from.primaryCaregiverPersonId === from.secondaryCaregiverPersonId)
    throw fieldError('removedFrom.secondaryCaregiverPersonId', 'SAME_PERSON', 'Choose another caregiver.');
  if (input.shelterAuthorization?.completed === 'yes' && !input.shelterAuthorization.completedBy)
    throw fieldError(
      'shelterAuthorization.completedBy',
      'REQUIRED',
      'Say how the shelter authorization was completed.',
    );
  const disability = input.disability;
  // Increment 242 (B4): "none apply" resets every item to No.
  if (
    disability?.diagnosed === NONE_APPLY &&
    Object.values(disability.conditions ?? {}).some((a) => a !== 'no')
  )
    throw fieldError(
      'disability.conditions',
      'NONE_APPLY',
      'Every condition is No when the exam or assessment found none of them.',
    );
  // Increment 242 (B4, OOH-20; PR5): the efforts answers whose table row asks the reason.
  const made = input.efforts?.made ?? [];
  if (defs && !input.efforts?.reasonNotMade)
    for (const effort of made)
      if (
        (await defs.decide(tx, EFFORTS_REASON, { effort }).catch(() => null))?.outputs[0]?.[
          'reasonRequired'
        ] === true
      )
        throw fieldError(
          'efforts.reasonNotMade',
          'REQUIRED',
          'Choose the reason for not making reasonable efforts.',
        );
  for (const [condition, answer] of Object.entries(disability?.conditions ?? {})) {
    const detail = disability?.details[condition];
    if (answer === 'yes' && (!detail || (!detail.startOn && !detail.startDateUnknown)))
      throw fieldError(
        `disability.details.${condition}`,
        'REQUIRED',
        'Give the start or diagnosis date of each condition answered Yes (or mark it unknown).',
      );
    if (detail?.endOn && detail.startOn && detail.endOn < detail.startOn)
      throw fieldError(`disability.details.${condition}`, 'BEFORE_START', 'The end is before the start.');
  }
  const details = Object.values(disability?.details ?? {});
  await assertCodes(tx, codes, [
    { field: 'manner', table: 'removal-manner', value: input.manner },
    { field: 'reasons', table: 'removal-reason', value: reasons },
    {
      field: 'circumstanceAnswers',
      table: 'removal-reason',
      value: Object.keys(input.circumstanceAnswers ?? {}),
    },
    { field: 'caretakerStructure', table: 'caretaker-structure', value: input.caretakerStructure ?? null },
    { field: 'legalCustody', table: 'legal-custody', value: input.legalCustody ?? null },
    {
      field: 'environmentAtRemoval',
      table: 'removal-environment',
      value: input.environmentAtRemoval ?? null,
    },
    { field: 'placedOnEntry', table: 'placement-on-entry', value: input.placedOnEntry ?? null },
    { field: 'efforts.factor', table: 'removal-factor', value: input.efforts?.factor ?? null },
    {
      field: 'efforts.reasonableEfforts',
      table: 'reasonable-efforts',
      value: input.efforts?.reasonableEfforts ?? null,
    },
    { field: 'efforts.made', table: 'reasonable-efforts', value: made },
    {
      field: 'efforts.reasonNotMade',
      table: 'no-efforts-reason',
      value: input.efforts?.reasonNotMade ?? null,
    },
    {
      field: 'disability.diagnosed',
      table: 'disability-diagnosed',
      value:
        disability?.diagnosed && !LEGACY_DIAGNOSED.includes(disability.diagnosed)
          ? disability.diagnosed
          : null,
    },
    {
      field: 'disability.conditions',
      table: 'afcars-condition',
      value: Object.keys(disability?.conditions ?? {}),
    },
    {
      field: 'disability.hygiene',
      table: 'disability-hygiene',
      value: details.flatMap((d) => d.hygiene ?? []),
    },
    {
      field: 'disability.specialNeeds',
      table: 'disability-special-needs',
      value: details.flatMap((d) => d.specialNeeds ?? []),
    },
  ]);
}

/** The removal columns a form sets. */
export function removalColumns(input: RemovalInput & { readonly legalCustody: string }) {
  const { primaryCaregiverPersonId, secondaryCaregiverPersonId, ...removedFrom } = input.removedFrom ?? {};
  return {
    removedAt: new Date(input.removedAt),
    manner: input.manner,
    reasons: applyingReasons(input),
    caretakerStructure: input.caretakerStructure ?? null,
    legalCustody: input.legalCustody,
    circumstances: input.circumstances.trim(),
    noUnsafeReason: input.noUnsafeReason?.trim() || null,
    environmentAtRemoval: input.environmentAtRemoval ?? null,
    circumstanceAnswers: input.circumstanceAnswers ?? {},
    removedFromPrimaryPersonId: primaryCaregiverPersonId ?? null,
    removedFromSecondaryPersonId: secondaryCaregiverPersonId ?? null,
    cjams: {
      placedOnEntry: input.placedOnEntry ?? null,
      removedFrom,
      efforts: input.efforts ?? {},
      justification: input.justification?.trim() || null,
      disability: input.disability ?? null,
      shelterAuthorization: input.shelterAuthorization ?? null,
    },
  };
}
