import { ValidationError } from '@ccwis/contracts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const optional = (max: number) => z.string().trim().max(max).nullish();

/** CJAMS Best Interest Determination (BID) grid row (video 1 f0096; video 3 f0091). */
const BidEntry = z.object({
  id: z.string().uuid().optional(),
  placementOn: isoDate,
  placementInfo: optional(500),
  determination: code,
  meetingOn: isoDate.nullish(),
});
/** CJAMS Education Alerts grid row: ACTION TYPE, START DATE, END DATE (video 1 f0097). */
const AlertEntry = z.object({
  id: z.string().uuid().optional(),
  actionType: code,
  startOn: isoDate,
  endOn: isoDate.nullish(),
});

/**
 * CJAMS Education Details (increment 155; video 1 f0095–f0103, video 3 f0087–f0091). Required as
 * CJAMS marks them: School name, Enrollment Date, Attendance Start Date (`fromOn`), Highest Grade
 * Completed (`level`), Current Grade, School Enrollment Type (`enrollment`) and Special Education?.
 * `grade`, `iep` and `plan504` are the fields recorded before increment 155; they stay readable.
 */
export const EducationBody = z.object({
  school: z.string().trim().min(1).max(200),
  schoolCode: code.nullish(),
  enrolledOn: isoDate,
  enrollmentDelay: code.nullish(),
  educationProgram: code.nullish(),
  schoolSetting: code.nullish(),
  transportation: code.nullish(),
  fromOn: isoDate,
  toOn: isoDate.nullish(),
  exitReason: code.nullish(),
  sasid: optional(40),
  noNewEnrollment: z.boolean().optional(),
  contactName: optional(120),
  officePhone: optional(30),
  officePhoneExt: optional(10),
  schoolSchedule: optional(200),
  schoolAdjustment: optional(500),
  daysAbsent: z.number().int().min(0).max(366).nullish(),
  absenceStatus: code.nullish(),
  extracurricular: optional(500),
  disciplinaryAction: code.nullish(),
  summerSchool: optional(200),
  level: code,
  currentGrade: code,
  enrollment: code,
  specialEducation: z.enum(['yes', 'no'], { message: 'Please select Special Education' }),
  iepStartOn: isoDate.nullish(),
  ifspStartOn: isoDate.nullish(),
  addressLine1: optional(200),
  addressLine2: optional(200),
  city: optional(80),
  state: code.nullish(),
  county: code.nullish(),
  postalCode: optional(10),
  bestInterest: z.array(BidEntry).max(50).optional(),
  alerts: z.array(AlertEntry).max(50).optional(),
  grade: optional(20),
  iep: z.boolean().optional(),
  plan504: z.boolean().optional(),
  note: optional(2000),
});

export const EDUCATION_CODES = {
  schoolCode: 'school',
  enrollment: 'school-enrollment',
  level: 'education-level',
  currentGrade: 'education-level',
  enrollmentDelay: 'education-enrollment-delay',
  educationProgram: 'education-program',
  schoolSetting: 'school-setting',
  transportation: 'educational-transportation',
  exitReason: 'school-exit-reason',
  absenceStatus: 'school-absence-status',
  disciplinaryAction: 'disciplinary-action',
  state: 'us-state',
  county: 'county',
} as const;

/** The dates CJAMS greys in the future on the Education Details pickers (video 1 f0096). */
const NOT_FUTURE = ['enrolledOn', 'fromOn', 'toOn', 'iepStartOn', 'ifspStartOn'] as const;
const LABELS: Record<(typeof NOT_FUTURE)[number], string> = {
  enrolledOn: 'Enrollment date',
  fromOn: 'Attendance start date',
  toOn: 'End date',
  iepStartOn: 'IEP start date',
  ifspStartOn: 'IFSP start date',
};

type Entry = Record<string, unknown> & { id?: string };
type Stamp = { updatedBy: string; updatedByName: string; updatedOn: string };
export type UserNames = (tx: Tx, ids: readonly string[]) => Promise<Record<string, string>>;

const same = (a: Entry, b: Entry, keys: readonly string[]) =>
  keys.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** New or changed grid rows get an id and who changed them, when; unchanged rows keep theirs. */
function stamped(next: readonly Entry[], prior: readonly Entry[], keys: readonly string[], s: Stamp) {
  return next.map((row) => {
    const before = prior.find((p) => p.id && p.id === row.id);
    if (before && same(before, row, keys)) return before;
    return { ...row, id: row.id ?? randomUUID(), ...s };
  });
}

/**
 * Checks and completes an education record before it is saved (increment 155): no future dates on
 * the Education Details pickers, the end not before the start, BID and alert rows stamped, and an
 * Attendance Information row added when the attendance dates or exit reason change.
 */
export async function prepareEducation(
  tx: Tx,
  body: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
  today: string,
  names: UserNames,
): Promise<Record<string, unknown>> {
  const problems = NOT_FUTURE.filter((f) => typeof body[f] === 'string' && (body[f] as string) > today).map(
    (field) => ({ field, code: 'FUTURE_DATE', message: `${LABELS[field]} cannot be in the future.` }),
  );
  if (problems.length) throw new ValidationError('Dates in the future are not allowed.', problems);
  if (body['toOn'] && (body['toOn'] as string) < (body['fromOn'] as string))
    throw new ValidationError('The end date cannot be before the attendance start date.', [
      { field: 'toOn', code: 'BEFORE_START', message: 'Before the attendance start date' },
    ]);
  for (const a of (body['alerts'] ?? []) as Entry[])
    if (a['endOn'] && (a['endOn'] as string) < (a['startOn'] as string))
      throw new ValidationError('An alert cannot end before it starts.', [
        { field: 'alerts', code: 'BEFORE_START', message: 'End date before the start date' },
      ]);
  const by = tx.actor.userId;
  const stamp: Stamp = {
    updatedBy: by,
    updatedByName: (await names(tx, [by]))[by] ?? 'Unknown user',
    updatedOn: tx.now.toISOString(),
  };
  const out: Record<string, unknown> = { ...body };
  // Rows a request leaves out are kept as they are (an API client that does not send the grids).
  if (body['bestInterest'] !== undefined)
    out['bestInterest'] = stamped(
      body['bestInterest'] as Entry[],
      (current?.['bestInterest'] ?? []) as Entry[],
      ['placementOn', 'placementInfo', 'determination', 'meetingOn'],
      stamp,
    );
  if (body['alerts'] !== undefined)
    out['alerts'] = stamped(
      body['alerts'] as Entry[],
      (current?.['alerts'] ?? []) as Entry[],
      ['actionType', 'startOn', 'endOn'],
      stamp,
    );
  const history = [...((current?.['attendanceHistory'] ?? []) as Entry[])];
  const field = (k: string) => (k in body ? body[k] : current?.[k]) ?? null;
  const attendance = { startOn: body['fromOn'], endOn: field('toOn'), exitReason: field('exitReason') };
  const was = current
    ? {
        startOn: current['fromOn'],
        endOn: current['toOn'] ?? null,
        exitReason: current['exitReason'] ?? null,
      }
    : null;
  if (!was || !same(was, attendance, ['startOn', 'endOn', 'exitReason']))
    history.push({ ...attendance, id: randomUUID(), ...stamp });
  out['attendanceHistory'] = history;
  return out;
}

/** The code values of the BID and alert rows, checked with the record's own fields. */
export function educationRowCodes(body: Record<string, unknown>) {
  return [
    ...((body['bestInterest'] ?? []) as Entry[]).map((b) => ({
      field: 'bestInterest',
      table: 'best-interest-determination',
      value: String(b['determination']),
    })),
    ...((body['alerts'] ?? []) as Entry[]).map((a) => ({
      field: 'alerts',
      table: 'education-alert-type',
      value: String(a['actionType']),
    })),
  ];
}
