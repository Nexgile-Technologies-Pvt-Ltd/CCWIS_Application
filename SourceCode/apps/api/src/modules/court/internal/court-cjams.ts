import { z } from 'zod';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { fieldError } from './court.access.js';

/**
 * Increment 177: the CJAMS Court fields (MAP r304-319, r651-722). Optional in the API; the screens
 * ask what CJAMS marks required. The IV-E findings and the order type follow from the CJAMS answers
 * through `court.order-language` and `court.hearing-outcome` (rules are data).
 */
const code = z.string().trim().min(1).max(64);
const text = (max = 2000) => z.string().trim().max(max);
const day = z.string().date();

export const HearingDetailsBody = z.object({
  hearingTypes: z.array(code).max(10).optional(),
  courtCaseNumbers: z
    .array(z.object({ personId: z.string().uuid(), number: text(60) }))
    .max(20)
    .optional(),
  annualNoticeOn: day.optional(),
  noticeSentOn: day.optional(),
  changeOfPermanency: z.boolean().optional(),
  changeOfPermanencyFtdm: z.boolean().optional(),
  magistrate: text(120).optional(),
  state: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  county: text(100).optional(),
  noFurtherInvolvement: z.boolean().optional(),
  exceptionAppealFiled: z.boolean().optional(),
  /** Increment 241 (§B2 Update hearing): "No further involvement with court" per client. */
  noFurtherInvolvementPersonIds: z.array(z.string().uuid()).max(40).optional(),
});
export type HearingDetails = z.infer<typeof HearingDetailsBody>;

const withDetails = z.object({ details: text().optional() });
export const OrderDetailsBody = z.object({
  language: z.record(code, withDetails).optional(),
  delayRemovalDays: z.number().int().min(0).max(365).optional(),
  checklist: z.record(code, withDetails).optional(),
  hcdm: z
    .object({
      role: code.optional(),
      authorized: z.boolean().optional(),
      name: text(200).optional(),
      email: z.string().trim().email().max(200).optional(),
      phone: text(30).optional(),
      address: text(500).optional(),
    })
    .optional(),
});
export type OrderDetails = z.infer<typeof OrderDetailsBody>;

export const CustodyDetailsBody = z.object({
  relationship: text(100).optional(),
  address: text(500).optional(),
  homePhone: text(30).optional(),
  workPhone: text(30).optional(),
  ext: text(10).optional(),
  reason: text().optional(),
});

export const RightsDetailsBody = z.object({
  servedOn: day.optional(),
  methodOfService: code.optional(),
  contested: z.enum(['yes', 'no']).optional(),
  petitionOn: day.optional(),
  decisionOn: day.optional(),
  relationship: code.optional(),
  termination: code.optional(),
  appealed: z.boolean().optional(),
  appealedBy: z.enum(['agency', 'client']).optional(),
  appealOn: day.optional(),
  appealDecision: code.optional(),
  appealDecisionOn: day.optional(),
  reason: text().optional(),
});
export type RightsDetails = z.infer<typeof RightsDetailsBody>;

export async function validateHearingDetails(
  tx: Tx,
  codes: CodeTableReader,
  d: HearingDetails,
): Promise<void> {
  await assertCodes(tx, codes, [
    { field: 'details.hearingTypes', table: 'hearing-type', value: d.hearingTypes ?? [] },
  ]);
}

type Finding =
  'contraryToWelfare' | 'reasonableEffortsPrevent' | 'reasonableEffortsPermanency' | 'bestInterest';
export interface DerivedOrder {
  readonly type: string;
  readonly findings: Partial<Record<Finding, boolean>>;
}

/**
 * The order type from the outcomes (the lowest priority wins) and the IV-E findings the checked
 * language gives. Two checked items that contradict each other are refused.
 */
export async function deriveOrder(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  outcomes: readonly string[],
  details: OrderDetails,
): Promise<DerivedOrder> {
  await assertCodes(tx, codes, [
    { field: 'outcomes', table: 'hearing-outcome', value: [...outcomes] },
    { field: 'details.language', table: 'court-order-language', value: Object.keys(details.language ?? {}) },
    {
      field: 'details.checklist',
      table: 'court-order-checklist',
      value: Object.keys(details.checklist ?? {}),
    },
    { field: 'details.hcdm.role', table: 'hcdm-role', value: details.hcdm?.role ?? null },
  ]);
  let type = '';
  let best = Infinity;
  for (const outcome of outcomes) {
    const out = (await defs.decide(tx, 'court.hearing-outcome', { outcome })).outputs[0] ?? {};
    const priority = Number(out['priority'] ?? 99);
    if (out['orderType'] && priority < best) {
      best = priority;
      type = String(out['orderType']);
    }
  }
  const findings: Partial<Record<Finding, boolean>> = {};
  for (const language of Object.keys(details.language ?? {})) {
    const out = (await defs.decide(tx, 'court.order-language', { language })).outputs[0] ?? {};
    const field = String(out['field'] ?? '') as Finding | '';
    if (!field) continue;
    const value = out['value'] === true;
    if (findings[field] !== undefined && findings[field] !== value)
      throw fieldError(
        'details.language',
        'CONTRADICTORY',
        'Two checked items of the court order contradict each other.',
      );
    findings[field] = value;
  }
  return { type, findings };
}

export async function validateRightsDetails(tx: Tx, codes: CodeTableReader, d: RightsDetails): Promise<void> {
  if (d.appealed && (!d.appealedBy || !d.appealOn))
    throw fieldError('details.appealOn', 'REQUIRED', 'Say who appealed and when.');
  if (d.decisionOn && d.petitionOn && d.decisionOn < d.petitionOn)
    throw fieldError('details.decisionOn', 'BEFORE_PETITION', 'The decision cannot be before the petition.');
  await assertCodes(tx, codes, [
    { field: 'details.methodOfService', table: 'tpr-method-of-service', value: d.methodOfService ?? null },
    { field: 'details.relationship', table: 'tpr-relationship', value: d.relationship ?? null },
    { field: 'details.termination', table: 'tpr-termination', value: d.termination ?? null },
    { field: 'details.appealDecision', table: 'tpr-appeal-decision', value: d.appealDecision ?? null },
  ]);
}

/** Whether an appeal still holds the termination in question (`court.tpr-appeal`). */
export async function appealPending(tx: Tx, defs: DefinitionReader, d: RightsDetails): Promise<boolean> {
  if (!d.appealed) return false;
  const out = (await defs.decide(tx, 'court.tpr-appeal', { appealDecision: d.appealDecision ?? '' }))
    .outputs[0];
  return out?.['pending'] !== false;
}
