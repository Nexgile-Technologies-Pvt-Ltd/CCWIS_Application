import { livingArrangement } from '@ccwis/db';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import { fieldError } from './removal.store.js';

/**
 * Increment 176: the CJAMS Living Arrangement form (FD 15 ¶220-269; MAP r216-260): caregivers and
 * their contact, luggage, and the hospitalization block of a hospital type (img19, img20).
 * Increment 184 (OOH-51): the hospital's address in parts, and the derived Type of Hospitalization
 * (`type`, set by the server from the `casework.living-arrangement` rule, never by the worker).
 */
const code = z.string().trim().min(1).max(64);
const yesNo = z.enum(['yes', 'no']);
const str = (max: number) => z.string().trim().max(max);
const instant = z.string().datetime({ offset: true });
export const ArrangementDetailsBody = z.object({
  relationshipToChild: code.optional(),
  caregiver1: str(200).optional(),
  caregiver2: str(200).optional(),
  address: z
    .object({
      line1: str(200).min(1),
      line2: str(200).optional(),
      city: str(100).optional(),
      state: str(2).min(2),
      county: str(100).min(1),
      zip: z.string().regex(/^\d{5}(-\d{4})?$/),
      homePhone: str(30).optional(),
      workPhone: str(30).optional(),
    })
    .optional(),
  comments: str(4000).optional(),
  luggage: z
    .object({ had: yesNo, newPurchased: yesNo.optional(), comments: str(4000).optional() })
    .optional(),
  hospitalization: z
    .object({
      hospitalName: str(200).min(1),
      // Increment 229 (spec part B, B7): "Hospital Phone Number" is not required.
      phone: str(30).optional(),
      room: str(50).optional(),
      roomPhone: str(30).optional(),
      address: str(500).optional(),
      hospitalAddress: z
        .object({
          line1: str(200).optional(),
          city: str(100).optional(),
          state: z
            .string()
            .regex(/^[A-Z]{2}$/)
            .optional(),
          county: str(100).optional(),
          zip: z
            .string()
            .regex(/^\d{5}(-\d{4})?$/)
            .optional(),
        })
        .optional(),
      type: code.optional(),
      erVisit: yesNo.optional(),
      erStartAt: instant.optional(),
      inpatientAdmission: yesNo.optional(),
      admittedOn: z.string().date().optional(),
      reason: code,
      reasonDetails: str(280).optional(),
      daysMedicalNecessity: z.number().int().min(0).max(3650).optional(),
      overstay: yesNo,
      overstayStartOn: z.string().date().optional(),
      overstayReason: code.optional(),
      discharged: yesNo.optional(),
      dischargedOn: z.string().date().optional(),
      dischargeRecommendation: str(2000).optional(),
      placementAfterDischarge: str(500).optional(),
      dischargeDiagnoses: str(2000).optional(),
      dischargePlan: str(2000).optional(),
    })
    .optional(),
});
export type ArrangementDetails = z.infer<typeof ArrangementDetailsBody>;

export interface ArrangementRule {
  readonly overlapFamily: string;
  readonly relationshipRequired: boolean;
  readonly healthRecordType: string;
  /** Increment 184: the derived Type of Hospitalization (code table hospitalization-type). */
  readonly hospitalizationType: string;
}

/** Checks the CJAMS fields against the type's rule (`casework.living-arrangement`) and code tables. */
export async function validateArrangement(
  tx: Tx,
  codes: CodeTableReader,
  rule: ArrangementRule,
  d: ArrangementDetails,
): Promise<void> {
  const h = d.hospitalization;
  if (rule.relationshipRequired && !d.relationshipToChild)
    throw fieldError('relationshipToChild', 'REQUIRED', 'Choose the caregiver’s relationship to the child.');
  if (rule.overlapFamily === 'hospital' && !h)
    throw fieldError('hospitalization', 'REQUIRED', 'Give the hospitalization details.');
  if (h) {
    if (h.erVisit === 'yes' && !h.erStartAt)
      throw fieldError('hospitalization.erStartAt', 'REQUIRED', 'Give the start of the ER visit.');
    // Increment 229 (spec part B, B7): Reason for Overstay is required if Yes; the start date is not.
    if (h.overstay === 'yes' && !h.overstayReason)
      throw fieldError('hospitalization.overstayReason', 'REQUIRED', 'Give the reason for the overstay.');
    if (h.overstay !== 'yes' && (h.overstayStartOn || h.overstayReason))
      throw fieldError(
        'hospitalization.overstay',
        'NOT_OVERSTAY',
        'An overstay start or reason needs Overstay "Yes".',
      );
  }
  await assertCodes(tx, codes, [
    // Increment 229 (OOH-D-45, Q-8): the two discharge lists.
    {
      field: 'hospitalization.dischargeRecommendation',
      table: 'hospital-discharge-recommendation',
      value: h?.dischargeRecommendation ?? null,
    },
    {
      field: 'hospitalization.placementAfterDischarge',
      table: 'placement-after-discharge',
      value: h?.placementAfterDischarge ?? null,
    },
    {
      field: 'relationshipToChild',
      table: 'living-arrangement-relationship',
      value: d.relationshipToChild ?? null,
    },
    { field: 'hospitalization.reason', table: 'hospitalization-reason', value: h?.reason ?? null },
    { field: 'hospitalization.overstayReason', table: 'overstay-reason', value: h?.overstayReason ?? null },
  ]);
}

/**
 * Arrangements of one family (Relative / Fictive Kin Home; hospitalization types) may not overlap for
 * the same child; every other type may (FD 15 ¶240-245). `familyOf` gives a type's family.
 */
export async function assertNoFamilyOverlap(
  tx: Tx,
  childPersonId: string,
  family: string,
  familyOf: (type: string) => Promise<string>,
  startAt: Date,
  endAt: Date | null,
  exceptId?: string,
): Promise<void> {
  if (!family) return;
  const rows = await tx.db
    .select({
      id: livingArrangement.id,
      type: livingArrangement.type,
      startAt: livingArrangement.startAt,
      endAt: livingArrangement.endAt,
    })
    .from(livingArrangement)
    .where(
      and(
        eq(livingArrangement.childPersonId, childPersonId),
        ne(livingArrangement.status, 'returned'),
        exceptId ? ne(livingArrangement.id, exceptId) : undefined,
      ),
    );
  const end = endAt?.getTime() ?? Infinity;
  for (const r of rows) {
    if ((await familyOf(r.type)) !== family) continue;
    if (startAt.getTime() < (r.endAt?.getTime() ?? Infinity) && r.startAt.getTime() < end)
      throw fieldError(
        'startAt',
        'OVERLAP',
        family === 'hospital'
          ? 'This hospitalization overlaps another hospitalization of the child.'
          : 'This arrangement overlaps another Relative / Fictive Kin Home arrangement of the child.',
      );
  }
}

/**
 * Increment 184 (OOH-51, CJAMS "Total length of stay"): whole days from the start of a
 * hospitalization to its end, or to today while it lasts.
 */
export function stayDays(
  h: ArrangementDetails['hospitalization'],
  startOn: string,
  endOn: string,
): number | null {
  if (!h) return null;
  const days = (Date.parse(`${endOn}T00:00:00Z`) - Date.parse(`${startOn}T00:00:00Z`)) / 86_400_000;
  return Math.max(0, Math.round(days));
}

/** Days of an overstay up to its end or today (FD 15 img20 "Number of Overstay days"). */
export function overstayDays(h: ArrangementDetails['hospitalization'], endOn: string): number | null {
  if (!h || h.overstay !== 'yes' || !h.overstayStartOn) return null;
  const days = (Date.parse(`${endOn}T00:00:00Z`) - Date.parse(`${h.overstayStartOn}T00:00:00Z`)) / 86_400_000;
  return Math.max(0, Math.round(days));
}
