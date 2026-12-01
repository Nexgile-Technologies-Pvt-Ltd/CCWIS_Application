import { ValidationError } from '@ccwis/contracts';
import { HOSPITALIZATION_DETAIL_LABELS } from '@ccwis/model';
import { z } from 'zod';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { HealthDetails, HospitalizationDetails } from '../person.api.js';
import {
  type HealthDocuments,
  prepareSubsection,
  SUBSECTION_DETAIL_BODIES,
  subsectionKind,
} from './health-subsections.js';

/** The health section's other hook (increment 205), so the profile service has one health import. */
export { raiseHealthFollowUps } from './health-follow-ups.js';

/**
 * Increment 230 (OOH-D-46): the structured details of a health record (`health_record.details`).
 * A hospitalization carries the Health › Hospitalization columns (ER visit, admission, hospital,
 * type, overstay, discharge) and the view's other fields; see docs/briefs/increment-230.md.
 */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);

export const HospitalizationDetailsBody = z
  .object({
    erVisitOn: isoDate.optional(),
    admittedOn: isoDate.optional(),
    hospitalName: z.string().trim().min(1).max(200),
    hospitalizationType: code.optional(),
    overstay: z.enum(['yes', 'no']),
    dischargedOn: isoDate.optional(),
    reason: code.optional(),
    overstayStartOn: isoDate.optional(),
    overstayReason: code.optional(),
    livingArrangementId: z.string().uuid().optional(),
  })
  .strict();

// Video 10 validation (increments 216–218): the other sub-sections' details beside hospitalization.
export const HealthDetailsBody = z
  .object({ hospitalization: HospitalizationDetailsBody.optional(), ...SUBSECTION_DETAIL_BODIES })
  .strict();

// The body and the port's interface describe the same shape.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameShape: Same<
  z.infer<typeof HospitalizationDetailsBody>,
  { -readonly [K in keyof HospitalizationDetails]: HospitalizationDetails[K] }
> = true;
void sameShape;

export const HOSPITALIZATION = 'hospitalization';
const PREFIX = 'details.hospitalization';
const fail = (field: string, code: string, message: string) =>
  new ValidationError(message, [{ field: `${PREFIX}.${field}`, code, message }]);

/** Date order and the rules a stay must meet, whoever records it (profile or approval). */
export function assertHospitalization(h: HospitalizationDetails, today: string): void {
  if (!h.erVisitOn && !h.admittedOn)
    throw fail('admittedOn', 'REQUIRED', 'Enter the ER visit date, the admission date or both.');
  for (const key of ['erVisitOn', 'admittedOn', 'dischargedOn', 'overstayStartOn'] as const) {
    const v = h[key];
    if (v && v > today)
      throw fail(
        key,
        'IN_FUTURE',
        `The ${HOSPITALIZATION_DETAIL_LABELS[key].toLowerCase()} cannot be in the future.`,
      );
  }
  if (h.erVisitOn && h.admittedOn && h.admittedOn < h.erVisitOn)
    throw fail('admittedOn', 'BEFORE_ER_VISIT', 'The admission cannot be before the ER visit.');
  const start = h.erVisitOn ?? h.admittedOn;
  if (h.dischargedOn && start && h.dischargedOn < (h.admittedOn ?? start))
    throw fail(
      'dischargedOn',
      'BEFORE_ADMISSION',
      'The discharge cannot be before the admission or ER visit.',
    );
  if (h.overstay === 'no' && (h.overstayStartOn || h.overstayReason))
    throw fail('overstay', 'NOT_OVERSTAY', 'An overstay start or reason needs Overstay "Yes".');
  if (h.overstayStartOn && start && h.overstayStartOn < start)
    throw fail('overstayStartOn', 'BEFORE_START', 'The overstay cannot start before the stay.');
}

/** The record's description from the details: one line with labels, not codes. */
export async function hospitalizationDescription(
  tx: Tx,
  codes: CodeTableReader,
  h: HospitalizationDetails,
): Promise<string> {
  const L = HOSPITALIZATION_DETAIL_LABELS;
  const label = async (table: string, key: string | undefined) =>
    key ? ((await codes.labelOf(tx, table, key)) ?? key) : '';
  return [
    `Hospitalization at ${h.hospitalName}`,
    h.hospitalizationType
      ? `${L.hospitalizationType.toLowerCase()} ${await label('hospitalization-type', h.hospitalizationType)}`
      : '',
    h.erVisitOn ? `${L.erVisitOn.toLowerCase()} ${h.erVisitOn}` : '',
    h.admittedOn ? `${L.admittedOn.toLowerCase()} ${h.admittedOn}` : '',
    h.reason ? `${L.reason.toLowerCase()} ${await label('hospitalization-reason', h.reason)}` : '',
    `${L.overstay.toLowerCase()} ${h.overstay === 'yes' ? 'yes' : 'no'}`,
    h.dischargedOn ? `${L.dischargedOn.toLowerCase()} ${h.dischargedOn}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 500);
}

/**
 * Increment 230: a health entry from the profile. The description is required unless it comes from
 * hospitalization details; the details need type `hospitalization`; their codes and dates are
 * checked; the period defaults to the stay (ER visit or admission to discharge) and the provider to
 * the hospital. On a change, details not sent are kept, and details sent replace them.
 */
export async function prepareHealth(
  tx: Tx,
  codes: CodeTableReader,
  body: Record<string, unknown>,
  today: string,
  current?: Record<string, unknown>,
  sub?: { readonly personId: string; readonly documents: HealthDocuments },
): Promise<Record<string, unknown>> {
  const details = body['details'] as HealthDetails | undefined;
  // Video 10 validation (increments 216–218): a Health sub-section entry (health-subsections.ts).
  const kind = subsectionKind(details as Record<string, unknown> | undefined);
  if (kind)
    return prepareSubsection(tx, codes, sub?.documents, kind, {
      body,
      personId: sub?.personId ?? '',
      today,
      current,
    });
  const h = details?.hospitalization;
  const type = (body['type'] as string | undefined) ?? (current?.['type'] as string | undefined);
  if (h && type !== HOSPITALIZATION)
    throw new ValidationError('Hospitalization details belong on a hospitalization record.', [
      { field: 'type', code: 'NOT_HOSPITALIZATION', message: 'Choose Hospitalization as the type' },
    ]);
  const out: Record<string, unknown> = { ...body };
  if (h) {
    assertHospitalization(h, today);
    await assertCodes(tx, codes, [
      {
        field: `${PREFIX}.hospitalizationType`,
        table: 'hospitalization-type',
        value: h.hospitalizationType ?? null,
      },
      { field: `${PREFIX}.reason`, table: 'hospitalization-reason', value: h.reason ?? null },
      { field: `${PREFIX}.overstayReason`, table: 'overstay-reason', value: h.overstayReason ?? null },
    ]);
    out['fromOn'] = body['fromOn'] ?? h.erVisitOn ?? h.admittedOn;
    if (!body['toOn'] && h.dischargedOn) out['toOn'] = h.dischargedOn;
    if (!body['provider']) out['provider'] = h.hospitalName;
    if (!body['description']) out['description'] = await hospitalizationDescription(tx, codes, h);
  }
  if (!out['description'] && !current)
    throw new ValidationError('Enter a description.', [
      { field: 'description', code: 'REQUIRED', message: 'Required' },
    ]);
  if (!out['description']) delete out['description'];
  if (details === undefined) delete out['details'];
  // A record changed to another type loses the hospitalization details it no longer describes.
  const stored = current?.['details'] as HealthDetails | undefined;
  if (type !== HOSPITALIZATION && stored?.hospitalization) out['details'] = {};
  return out;
}
