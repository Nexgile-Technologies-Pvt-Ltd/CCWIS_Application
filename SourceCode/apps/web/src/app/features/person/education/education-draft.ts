/**
 * The CJAMS Education Details form as data (increment 155; video 1 f0095–f0103, video 3 f0087–f0091):
 * the draft the page edits, the body the API takes (`POST/PUT /persons/:id/sections/education`)
 * and the required fields with their CJAMS labels.
 */

/** One school of the directory (`GET /person/school-directory`). */
export interface SchoolEntry {
  readonly key: string;
  readonly name: string;
  readonly line1: string;
  readonly line2: string;
  readonly city: string;
  readonly state: string;
  readonly county: string;
  readonly postalCode: string;
  readonly phone: string;
}

export interface BidRow {
  id?: string;
  placementOn: string;
  placementInfo: string;
  determination: string;
  meetingOn: string;
  updatedByName?: string;
  updatedOn?: string;
}
export interface AlertRow {
  id?: string;
  actionType: string;
  startOn: string;
  endOn: string;
  updatedByName?: string;
  updatedOn?: string;
}
export interface AttendanceRow {
  startOn: string | null;
  endOn: string | null;
  exitReason: string | null;
  updatedByName?: string;
  updatedOn?: string;
}

/** The text, date and coded fields, by API name. */
export const TEXT_FIELDS = [
  'school',
  'schoolCode',
  'enrolledOn',
  'enrollmentDelay',
  'educationProgram',
  'schoolSetting',
  'transportation',
  'fromOn',
  'toOn',
  'exitReason',
  'sasid',
  'contactName',
  'officePhone',
  'officePhoneExt',
  'schoolSchedule',
  'schoolAdjustment',
  'absenceStatus',
  'extracurricular',
  'disciplinaryAction',
  'summerSchool',
  'level',
  'currentGrade',
  'enrollment',
  'specialEducation',
  'iepStartOn',
  'ifspStartOn',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'county',
  'postalCode',
] as const;
type TextField = (typeof TEXT_FIELDS)[number];

export interface EducationDraft {
  values: Record<TextField, string>;
  daysAbsent: string;
  noNewEnrollment: boolean;
  bestInterest: BidRow[];
  alerts: AlertRow[];
}

/** CJAMS required fields (asterisks in video 1 f0095 and video 3 f0089), in form order. */
export const REQUIRED: readonly [TextField, string][] = [
  ['school', 'School name'],
  ['enrolledOn', 'Enrollment date'],
  ['fromOn', 'Attendance start date'],
  ['level', 'Highest grade completed'],
  ['currentGrade', 'Current grade'],
  ['enrollment', 'School enrollment type'],
  ['specialEducation', 'Special education?'],
];

/** The code tables the Education tab reads. */
export const EDUCATION_TABLES = [
  'education-level',
  'school-enrollment',
  'education-enrollment-delay',
  'education-program',
  'school-setting',
  'educational-transportation',
  'school-exit-reason',
  'disciplinary-action',
  'school-absence-status',
  'best-interest-determination',
  'education-alert-type',
  'us-state',
  'county',
];

/** CJAMS Documents panels (video 1 f0097): one documents subject per quarter. */
export const REPORT_CARDS: readonly [string, string][] = [
  ['person.education-q1', '1st Quarter Report Card'],
  ['person.education-q2', '2nd Quarter Report Card'],
  ['person.education-q3', '3rd Quarter Report Card'],
  ['person.education-q4', '4th Quarter Report Card'],
];

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

export function draftOf(item: Record<string, unknown> | null): EducationDraft {
  const values = Object.fromEntries(TEXT_FIELDS.map((f) => [f, str(item?.[f])])) as Record<TextField, string>;
  const rows = <T>(k: string) => ((item?.[k] ?? []) as T[]).map((r) => ({ ...r }));
  return {
    values,
    daysAbsent: str(item?.['daysAbsent']),
    noNewEnrollment: item?.['noNewEnrollment'] === true,
    bestInterest: rows<BidRow>('bestInterest').map((b) => ({
      ...b,
      placementInfo: str(b.placementInfo),
      meetingOn: str(b.meetingOn),
    })),
    alerts: rows<AlertRow>('alerts').map((a) => ({ ...a, endOn: str(a.endOn) })),
  };
}

/** The API body: empty fields are left out (or sent as null to clear them), grid stamps dropped. */
export function bodyOf(d: EducationDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of TEXT_FIELDS) {
    const v = d.values[f].trim();
    body[f] = v ? v : null;
  }
  for (const f of [
    'school',
    'enrolledOn',
    'fromOn',
    'level',
    'currentGrade',
    'enrollment',
    'specialEducation',
  ])
    if (body[f] === null) delete body[f];
  body['daysAbsent'] = d.daysAbsent === '' ? null : Math.round(Number(d.daysAbsent));
  body['noNewEnrollment'] = d.noNewEnrollment;
  body['bestInterest'] = d.bestInterest.map((b) => ({
    ...(b.id ? { id: b.id } : {}),
    placementOn: b.placementOn,
    placementInfo: b.placementInfo.trim() || null,
    determination: b.determination,
    meetingOn: b.meetingOn || null,
  }));
  body['alerts'] = d.alerts.map((a) => ({
    ...(a.id ? { id: a.id } : {}),
    actionType: a.actionType,
    startOn: a.startOn,
    endOn: a.endOn || null,
  }));
  return body;
}

/** The labels of the required fields left empty (checked before the request, as CJAMS does). */
export function missingOf(d: EducationDraft): string[] {
  return REQUIRED.filter(([f]) => !d.values[f].trim()).map(([, label]) => label);
}

/** Increment 248 (part B, B8): the toast after a save. */
export const EDUCATION_SAVED = 'Education Details Saved Successfully';
/** B8: shown when ADD is pressed on the Best Interest Determination grid before the first save. */
export const BID_GUARD = 'Please Save the Education Details before Adding the Best Interest Determination';
/** B8: shown when ADD is pressed on the Education Alerts grid before the first save. */
export const ALERT_GUARD = 'Please save the education details to create an education alert';

/** B8's fields, each with the draft field that holds it (the form has them all). */
export const B8_FIELDS: readonly [label: string, field: TextField | 'daysAbsent'][] = [
  ['School Enrollment Type', 'enrollment'],
  ['Delay in Enrollment', 'enrollmentDelay'],
  ['School Adjustment', 'schoolAdjustment'],
  ['Special Education', 'specialEducation'],
  ['Educational Transportation', 'transportation'],
  ['IEP start date', 'iepStartOn'],
  ['IFSP start date', 'ifspStartOn'],
  ['Attendance Received / Verified / Excused', 'absenceStatus'],
  ['Attendance Start Date', 'fromOn'],
  ['Number Of Days Absence', 'daysAbsent'],
  ['Disciplinary Action', 'disciplinaryAction'],
  ['School Exit Reason', 'exitReason'],
  ['Extracurricular/Activities/Services', 'extracurricular'],
  ['County', 'county'],
  ['Zip Code', 'postalCode'],
];
