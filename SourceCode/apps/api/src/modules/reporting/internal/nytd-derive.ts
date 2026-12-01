import { NYTD_SERVICE_ELEMENTS, NYTD_SURVEY_FIELDS } from '@ccwis/model';
import type { PersonDemographics, PersonWellbeing } from '../../person/person.api.js';

/**
 * The NYTD populations and elements of one youth (45 CFR 1356.81–1356.83; increment 159). Pure: the
 * service reads the source records and passes them in. Federal extract: second human review.
 *
 * - Served (1356.81(a)): an independent living service in the period that the agency paid for or
 *   provided (the `source` mapping row says yes).
 * - Baseline (1356.81(b)): the 17th birthday in the period, in a cohort fiscal year (2011 and every
 *   third year by default), while in foster care.
 * - Follow-up (1356.81(c)): the 19th or 21st birthday in the period, after taking part in the
 *   baseline survey of a cohort year. Sampling (1356.84) is not built (Q159-3).
 */
export type Population = 'served' | 'baseline' | 'followup';
export type SurveyKind = 'baseline' | 'followup' | 'none';
/** (g)(35) against the survey window: see `reporting.nytd-validation`. */
export type SurveyWindow = 'within' | 'early' | 'late' | 'outside' | '-';

export interface NytdService {
  readonly providedOn: string;
  readonly category: string;
  readonly source: string;
  readonly adjudicatedDelinquent: string | null;
}
export interface NytdSurvey {
  readonly surveyedOn: string;
  readonly answers: Readonly<Record<string, unknown>>;
}
export interface NytdYouth {
  readonly personId: string;
  readonly demographics: PersonDemographics | undefined;
  readonly wellbeing: PersonWellbeing | undefined;
  /** The youth's removal episodes that overlap the period or the survey dates. */
  readonly episodes: readonly { removedAt: Date; exitAt: Date | null }[];
  readonly services: readonly NytdService[];
  readonly surveys: readonly NytdSurvey[];
}
export interface NytdContext {
  readonly periodStart: string;
  readonly periodEnd: string;
  /** The federal value for a product code (`reporting.nytd-mapping`), or null when unmapped. */
  readonly map: (element: string, code: string) => string | null;
  readonly parameter: (setting: string) => number;
  readonly agencyCode: string;
  readonly localAgency: string;
}
export interface DerivedYouth {
  readonly populations: readonly Population[];
  readonly survey: SurveyKind;
  readonly window: SurveyWindow;
  /** Element values by element number; null when blank. */
  readonly elements: Readonly<Record<string, string | null>>;
  /** Source problems found while deriving (an unmapped service category). */
  readonly notes: readonly { element: number; kind: 'invalid'; message: string }[];
}

const DAY = 86_400_000;
const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(toDate(d).getTime() + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY);
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

/** The federal fiscal year of a date: October starts the next year's. */
export function fiscalYear(date: string): number {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return m >= 10 ? y + 1 : y;
}

/** The date of the birthday at the age (29 February falls on 28 February in other years). */
export function birthdayAt(birthDate: string, age: number): string {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  const year = y + age;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** In foster care on the day: removed by the end of it and not yet exited at its start. */
export function inCareOn(episodes: NytdYouth['episodes'], day: string): boolean {
  const start = toDate(day);
  const end = new Date(start.getTime() + DAY);
  return episodes.some((e) => e.removedAt < end && (!e.exitAt || e.exitAt > start));
}

function inCareDuring(episodes: NytdYouth['episodes'], from: string, to: string): boolean {
  const start = toDate(from);
  const end = new Date(toDate(to).getTime() + DAY);
  return episodes.some((e) => e.removedAt < end && (!e.exitAt || e.exitAt > start));
}

const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

/** Cohort fiscal years: the first and every interval after it (1356.81(b)). */
const cohortYear = (fy: number, ctx: NytdContext) => {
  const first = ctx.parameter('baseline-first-fy');
  const every = ctx.parameter('cohort-interval-years') || 1;
  return fy >= first && (fy - first) % every === 0;
};

/** The populations of the youth, which survey applies and which survey record answers it. */
function surveyOf(y: NytdYouth, ctx: NytdContext) {
  const birth = y.demographics?.birthDate;
  if (!birth) return { survey: 'none' as const, window: '-' as const, record: undefined };
  const window = ctx.parameter('survey-window-days');
  const baselineAge = ctx.parameter('baseline-age');
  const b17 = birthdayAt(birth, baselineAge);
  const b18 = birthdayAt(birth, baselineAge + 1);
  const latest = (from: string, before: string) =>
    y.surveys
      .filter((s) => s.surveyedOn >= from && s.surveyedOn < before)
      .sort((a, b) => a.surveyedOn.localeCompare(b.surveyedOn))
      .at(-1);
  if (
    inRange(b17, ctx.periodStart, ctx.periodEnd) &&
    cohortYear(fiscalYear(b17), ctx) &&
    inCareOn(y.episodes, b17)
  ) {
    const record = latest(addDays(b17, -window), b18);
    const days = record ? daysBetween(b17, record.surveyedOn) : 0;
    const w: SurveyWindow = !record ? '-' : days < 0 ? 'early' : days > window ? 'late' : 'within';
    return { survey: 'baseline' as const, window: w, record };
  }
  const participatedAtBaseline =
    cohortYear(fiscalYear(b17), ctx) &&
    y.surveys.some(
      (s) =>
        s.surveyedOn >= addDays(b17, -window) &&
        s.surveyedOn < b18 &&
        ctx.map('34', String(s.answers['reportingStatus'] ?? '')) === 'youth participated',
    );
  for (const age of [ctx.parameter('followup-age-first'), ctx.parameter('followup-age-second')]) {
    const birthday = birthdayAt(birth, age);
    if (!participatedAtBaseline || !inRange(birthday, ctx.periodStart, ctx.periodEnd)) continue;
    const record = latest(ctx.periodStart, birthdayAt(birth, age + 1));
    const w: SurveyWindow = !record ? '-' : record.surveyedOn <= ctx.periodEnd ? 'within' : 'outside';
    return { survey: 'followup' as const, window: w, record };
  }
  return { survey: 'none' as const, window: '-' as const, record: undefined };
}

/** The youth's record for the period, or null when the youth is in no NYTD population. */
export function deriveNytdYouth(y: NytdYouth, ctx: NytdContext, recordNumber: string): DerivedYouth | null {
  const notes: DerivedYouth['notes'][number][] = [];
  const services = y.services.filter(
    (s) => inRange(s.providedOn, ctx.periodStart, ctx.periodEnd) && ctx.map('source', s.source) === 'yes',
  );
  const { survey, window, record } = surveyOf(y, ctx);
  const populations: Population[] = [
    ...(services.length ? (['served'] as const) : []),
    ...(survey !== 'none' ? [survey] : []),
  ];
  if (!populations.length) return null;
  const d = y.demographics;
  const coded = (element: string, code: string | null | undefined) =>
    code ? (ctx.map(element, code) ?? code) : null;
  const races = new Set((d?.races ?? []).map((r) => ctx.map('race', r) ?? `unmapped:${r}`));
  const el: Record<string, string | null> = {
    '1': ctx.agencyCode || null,
    '2': ctx.periodEnd.slice(0, 7).replace('-', ''),
    '3': recordNumber,
    '4': d?.birthDate ?? null,
    '5': coded('5', d?.sex),
  };
  for (const n of [6, 7, 8, 9, 10, 11, 12])
    el[String(n)] = races.size ? (races.has(String(n)) ? 'yes' : 'no') : null;
  for (const r of races)
    if (r.startsWith('unmapped:'))
      notes.push({ element: 6, kind: 'invalid', message: `Race "${r.slice(9)}" has no NYTD mapping.` });
  el['13'] = coded('13', d?.ethnicity);

  if (services.length) {
    el['14'] = inCareDuring(y.episodes, ctx.periodStart, ctx.periodEnd) ? 'yes' : 'no';
    el['15'] = ctx.localAgency || null;
    el['16'] = d?.tribalAffiliation ? 'yes' : 'no';
    const delinquent = services.map((s) => s.adjudicatedDelinquent).filter(Boolean);
    el['17'] = delinquent.includes('yes') ? 'yes' : delinquent.length ? 'no' : null;
    const school = (y.wellbeing?.education ?? [])
      .filter((e) => (!e.fromOn || e.fromOn <= ctx.periodEnd) && (!e.toOn || e.toOn >= ctx.periodStart))
      .sort((a, b) => (b.fromOn ?? '').localeCompare(a.fromOn ?? ''))[0];
    el['18'] = coded('18', school?.level);
    el['19'] = school ? (school.specialEducation ?? (school.iep ? 'yes' : 'no')) : null;
    const received = new Set<string>();
    for (const s of services) {
      const n = ctx.map('service', s.category);
      if (n) received.add(n);
      else
        notes.push({
          element: NYTD_SERVICE_ELEMENTS[0]!,
          kind: 'invalid',
          message: `Service category "${s.category}" has no NYTD element mapping; the service is not reported.`,
        });
    }
    for (const n of NYTD_SERVICE_ELEMENTS) el[String(n)] = received.has(String(n)) ? 'yes' : 'no';
  }

  if (survey !== 'none') {
    const a = record?.answers ?? {};
    const status = coded('34', text(a['reportingStatus']));
    el['34'] = status;
    el['36'] = inCareOn(y.episodes, record?.surveyedOn ?? ctx.periodEnd) ? 'yes' : 'no';
    if (status === 'youth participated') el['35'] = record?.surveyedOn ?? null;
    for (const [n, field] of Object.entries(NYTD_SURVEY_FIELDS)) {
      if (n === '34' || n === '35') continue;
      el[n] = coded(n === '46' ? '46' : 'answer', text(a[field]));
    }
  }
  return { populations, survey, window, elements: el, notes };
}
