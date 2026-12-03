import type { BriefcaseCase, CaseKind, CasePerson, ReferenceTable } from '@/core/api/types';
import {
  subjectIds,
  validateResponse,
  type ErrorDetail,
  type FieldDefinition,
  type FieldValue,
  type FormDefinition,
  type FormResponse,
} from '@/core/shared';
import { zonedParts } from '@/core/util/time';
import type { CpsAssessmentBody, CpsReviseBody } from '../schemas/assessment-cps';
import type { ServiceAssessmentBody, ServiceReviseBody } from '../schemas/assessment-service';
import type { CatalogueFields, FormsCaseFields } from '../types';

/**
 * Assessment rules on the device (MOB-FORM-01, MOB-FORM-02). The answers are checked by CCWIS's own
 * form engine (@ccwis/engine-forms through src/core/shared) against the downloaded definition, the
 * downloaded code tables and the case's people, as the server does on save and submit
 * (investigation/internal/assessment-people.ts validateAssessment; casework/internal/
 * case-assessment-children.ts validatedForm). Device checks give fast feedback; CCWIS decides at sync.
 */

type GridRow = Readonly<Record<string, string | number | boolean | null>>;

export const MESSAGES = {
  /** assessment-people.ts coveredChildren. */
  chooseChild: 'Choose the child this assessment is for.',
  /** assessment-people.ts / case-assessment-children.ts: the summary of a refused save. */
  checkAnswers: 'Check the highlighted answers.',
  /** assessment-lifecycle.ts assertEditable. */
  notEditable: 'Only a draft or rejected assessment can be changed.',
  /** cps-assessments.service.ts send. */
  alreadySent: 'This assessment is already with the supervisor.',
  /** assessment-lifecycle.ts assertOffered. */
  notOffered: 'This assessment is not offered for the program assignments on this case.',
} as const;

/** Age in whole years on a day (`YYYY-MM-DD`); copied from apps/web/src/app/shared/assessment-context.ts ageOn. */
export function ageOnDay(birthDate: string | null | undefined, today: string): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/**
 * The children an assessment can be for: alleged victims, children and household members under 18
 * (apps/web/src/app/shared/assessment-context.ts assessmentChildren; investigation/internal/
 * assessment-people.ts). A service case counts its members with the child role
 * (casework/internal/case-assessment-children.ts:74).
 */
export function assessmentChildren(kind: CaseKind, people: readonly CasePerson[], today: string): CasePerson[] {
  if (kind === 'service') return people.filter((p) => p.roles.includes('child'));
  return people.filter(
    (p) =>
      p.roles.includes('alleged-victim') ||
      p.roles.includes('child') ||
      (p.roles.includes('household-member') && (ageOnDay(p.person?.birthDate, today) ?? 99) < 18),
  );
}

/** Now in the agency's time zone as a form date-time, YYYY-MM-DDTHH:mm (web session.service.ts agencyNow). */
export function agencyNow(ms: number, timeZone: string): string {
  const p = zonedParts(ms, timeZone);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
}

/** What the record a form is about supplies (packages/design/angular/form-renderer.component.ts FormContext). */
export interface FormContext {
  readonly values: Readonly<Record<string, FieldValue>>;
  readonly rows: Readonly<Record<string, readonly GridRow[]>>;
  readonly attributes: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

const personName = (p: CasePerson['person']): string => (p ? `${p.givenName} ${p.familyName}` : 'Unknown person');

/**
 * The pre-fill context from the case on the device (apps/web/src/app/shared/assessment-context.ts
 * assessmentContext, without the server pre-fill of AssessmentContextView, which the mobile API does not
 * carry). Values the device does not hold (head of household, relationships) stay empty for the worker.
 */
export function assessmentContext(
  c: BriefcaseCase,
  user: { displayName: string; agencyName: string | null },
  now: string,
  label: (table: string, key: string) => string,
): FormContext {
  const today = now.slice(0, 10);
  const members: GridRow[] = c.people.map((p) => ({
    name: personName(p.person),
    dob: p.person?.birthDate ?? null,
    relationship: p.roles[0] ? label('participant-role', p.roles[0]) : null,
    caregiver: null,
  }));
  const attributes = Object.fromEntries(
    c.people.map((p) => [
      p.personId,
      {
        age: String(ageOnDay(p.person?.birthDate, today) ?? ''),
        clientId: p.person?.personNumber ?? '',
        dob: p.person?.birthDate ?? '',
      },
    ]),
  );
  return {
    values: {
      now,
      today,
      'case.number': c.caseNumber,
      'case.headOfHousehold': null,
      'case.headOfHouseholdRelationship': null,
      'case.supervisor': c.supervisor?.name ?? null,
      'case.ldss': user.agencyName,
      'user.name': user.displayName,
    },
    rows: { 'case.members': members },
    attributes,
  };
}

/** Every answerable field: a repeating section counts as one grid of its entries (engine-forms repeat.ts). */
function topFields(def: FormDefinition): { field: FieldDefinition; prefillRows?: string }[] {
  return def.sections.flatMap((s) =>
    s.repeat
      ? [{ field: { key: s.key, label: s.label, type: 'grid' as const }, ...(s.repeat.prefillRows ? { prefillRows: s.repeat.prefillRows } : {}) }]
      : s.fields.map((field) => ({ field })),
  );
}

/**
 * The answers a new assessment starts with: prefilled values from the record, a prefilled grid's
 * starting rows (only the grid's own columns) and a field's default (form-renderer.component.ts
 * constructor and prefilled()). Nothing else is answered for the worker.
 */
export function initialAnswers(def: FormDefinition, ctx: FormContext): FormResponse {
  const out: Record<string, FieldValue> = {};
  for (const { field, prefillRows } of topFields(def)) {
    if (field.type === 'guidance') continue;
    const rowsKey = field.prefillRows ?? prefillRows;
    let value: FieldValue | undefined;
    if (field.type === 'grid' && rowsKey) {
      const keys = (field.columns ?? []).map((c) => c.key);
      const rows = ctx.rows[rowsKey];
      value = rows?.map((r) => (keys.length ? Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]!])) : r));
    } else if (field.prefill) {
      value = ctx.values[field.prefill] ?? undefined;
    }
    value ??= field.default;
    if (value !== undefined && value !== null) out[field.key] = value;
  }
  return out;
}

/** Option lists: code tables on the device and the case's people (assessment-people.ts assessmentPeople). */
export type OptionLists = ReadonlyMap<string, readonly string[]>;

export function optionLists(
  kind: CaseKind,
  c: BriefcaseCase,
  tables: readonly ReferenceTable[],
  today: string,
): OptionLists {
  const lists = new Map<string, readonly string[]>();
  for (const t of tables) lists.set(t.key, t.values.map((v) => v.key));
  lists.set('case.persons', [...new Set(c.people.map((p) => p.personId))]);
  lists.set('case.children', [...new Set(assessmentChildren(kind, c.people, today).map((p) => p.personId))]);
  return lists;
}

/** The field (or grid column) an error id names: `field`, or `grid.row.column` (engine-forms grid.ts cellKey). */
export function fieldOf(def: FormDefinition, id: string): FieldDefinition | undefined {
  const [top, , column] = id.split('.');
  for (const s of def.sections) {
    if (s.repeat && s.key === top) {
      if (!column) return undefined;
      if (column === (s.repeat.personKey ?? 'person'))
        return { key: column, label: s.repeat.personLabel, type: 'select', optionsFrom: s.repeat.persons };
      return s.fields.find((f) => f.key === column);
    }
    const f = s.fields.find((x) => x.key === top);
    if (f) return column ? f.columns?.find((c) => c.key === column) : f;
  }
  return undefined;
}

/**
 * The answers checked as CCWIS checks them: a draft may leave required answers empty but not give
 * wrong ones; a submit needs everything. A choice whose option list the device does not hold (a code
 * table not downloaded, the case's documents) is left for CCWIS to check at sync, so the device never
 * refuses what CCWIS would accept.
 */
export function checkAnswers(def: FormDefinition, answers: FormResponse, lists: OptionLists, draft: boolean): ErrorDetail[] {
  const problems = validateResponse(def, answers, (t) => lists.get(t) ?? []);
  return problems.filter((p) => {
    if (draft && p.code === 'REQUIRED') return false;
    if (p.code !== 'INVALID' || !p.field) return true;
    const field = fieldOf(def, p.field);
    const table = field?.codeTable ?? field?.optionsFrom;
    return !table || lists.has(table);
  });
}

/**
 * The children a per-child assessment covers (assessment-people.ts coveredChildren): the form's child
 * grid, else the child named with it. A draft may name none yet; a submitted one needs at least one.
 */
export function coveredChildren(
  perChild: boolean,
  def: FormDefinition,
  answers: FormResponse,
  childPersonId: string | null,
  children: readonly string[],
  draft: boolean,
): { ids: string[]; error: ErrorDetail | null } {
  if (!perChild) return { ids: [], error: null };
  const fromGrid = subjectIds(def, answers);
  const ids = fromGrid.length ? fromGrid : childPersonId ? [childPersonId] : [];
  if (ids.some((id) => !children.includes(id)) || (!draft && ids.length === 0))
    return { ids, error: { field: 'childPersonId', code: 'REQUIRED', message: MESSAGES.chooseChild } };
  return { ids, error: null };
}

/** The case's catalogue as the device received it (FormsCaseFields). */
export function catalogueOf(c: BriefcaseCase): readonly CatalogueFields[] {
  return (c as BriefcaseCase & FormsCaseFields).assessmentTemplates ?? [];
}

/** Templates the worker may start: offered on the case, enabled and not legacy (assessment-lifecycle.ts startable). */
export function startableTemplates(c: BriefcaseCase): CatalogueFields[] {
  return catalogueOf(c).filter((t) => t.offered !== false && !t.legacy);
}

/** The template's label from its code table: assessment-type (CPS) or inhome-assessment-type (service). */
export function templateTable(kind: CaseKind): string {
  return kind === 'cps' ? 'assessment-type' : 'inhome-assessment-type';
}

/** POST .../assessments body (cps-assessments.controller.ts / case-assessments.controller.ts AssessmentBody). */
export function createBody(
  kind: CaseKind,
  a: { template: string; answers: FormResponse; childPersonId: string | null; draft: boolean; supervisorId: string | null },
): CpsAssessmentBody | ServiceAssessmentBody {
  const common = {
    ...(a.childPersonId ? { childPersonId: a.childPersonId } : {}),
    answers: a.answers as CpsAssessmentBody['answers'],
    ...(a.draft ? { draft: true } : {}),
    ...(a.supervisorId ? { supervisorId: a.supervisorId } : {}),
  };
  return kind === 'cps' ? { type: a.template, ...common } : { template: a.template, ...common };
}

/** PUT .../assessments/:id body (ReviseBody); the service case may name the child. */
export function reviseBody(kind: CaseKind, answers: FormResponse, childPersonId: string | null): CpsReviseBody | ServiceReviseBody {
  const base = { answers: answers as CpsReviseBody['answers'] };
  return kind === 'service' && childPersonId ? { ...base, childPersonId } : base;
}

/** POST .../assessments/:id/submit body (SendBody). */
export function sendBody(supervisorId: string | null): { supervisorId?: string } {
  return supervisorId ? { supervisorId } : {};
}

/** Answers compared by value, key order ignored (an unchanged assessment needs no save). */
export function sameAnswers(a: FormResponse | null, b: FormResponse | null): boolean {
  return stable(a ?? {}) === stable(b ?? {});
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}
