import type { GridRow } from '@ccwis/engine-forms';
import type { FormContext, OptionItem } from '@ccwis/design/angular';
import type {
  AssessmentContextPerson,
  AssessmentContextView,
  CaseView,
  ServiceCaseView,
} from '../core/api/ccwis-api';

/**
 * Increment 204 (A-15, A-16, B-16): ONE assessment pre-fill context for the CPS case and the service
 * case, generalised from the CPS-only builder of increment 147. Pure functions: the host passes the
 * case, the signed-in user, `now` and a code labeller, and optionally the server's
 * `AssessmentContextView` (`CcwisApi.assessmentContext`), which adds the person-record pre-fill.
 * The context keys are listed in docs/briefs/increment-204.md (the key map for form definitions).
 */
export type Label = (table: string, key: string) => string;
export interface ContextUser {
  readonly displayName: string;
  readonly agencyName: string;
}

/** The people of either case (CPS participants, service case members). */
type CaseLike = Pick<
  CaseView,
  'caseNumber' | 'supervisor' | 'relationships' | 'intakeSummary' | 'participants'
>;
type Participant = CaseView['participants'][number];
type Member = ServiceCaseView['members'][number];
type Person = Participant | Member;

/** Framework-free (no labels.ts import), so the builder unit-tests in node. */
const personName = (p: { givenName: string; familyName: string } | null | undefined): string =>
  p ? `${p.givenName} ${p.familyName}` : 'Unknown person';
const todayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

const isCps = (c: CaseLike | ServiceCaseView): c is CaseLike => 'participants' in c;
const peopleOf = (c: CaseLike | ServiceCaseView | null): readonly Person[] =>
  c ? (isCps(c) ? c.participants : c.members) : [];

/** Age in whole years on a day (`YYYY-MM-DD`); null without a birth date. */
export function ageOn(birthDate: string | null | undefined, today: string): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** Children an assessment can be for: alleged victims, children and household members under 18. */
export function assessmentChildren(
  c: CaseLike | ServiceCaseView | null,
  today: string = todayOf(Date.now()),
): Person[] {
  return peopleOf(c).filter(
    (p) =>
      p.roles.includes('alleged-victim') ||
      p.roles.includes('child') ||
      (p.roles.includes('household-member') && (ageOn(p.person?.birthDate, today) ?? 99) < 18),
  );
}

/** The case's people as options for fields that pick them (`case.persons`, `case.children`). */
export function peopleOptions(c: CaseLike | ServiceCaseView | null): Record<string, OptionItem[]> {
  const opt = (p: Person) => ({ key: p.personId, label: personName(p.person) });
  return { 'case.persons': peopleOf(c).map(opt), 'case.children': assessmentChildren(c).map(opt) };
}

/**
 * Increment 147 (SAFE-C and MFIRA headers), kept for both cases: the case id, head of household and
 * relationship (CPS), worker, supervisor and local department, now, the member rows and each
 * person's age and client id; with `prefill`, everything the server context adds (A-15, A-16).
 */
export function assessmentContext(
  c: CaseLike | ServiceCaseView | null,
  user: ContextUser | null,
  now: string,
  label: Label,
  prefill: AssessmentContextView | null = null,
): FormContext {
  if (!c) return prefill ? prefillContext(prefill, now, label) : { values: { now } };
  const people = peopleOf(c);
  const headId = isCps(c) ? c.intakeSummary?.headOfHouseholdPersonId : prefill?.headOfHouseholdPersonId;
  const head = people.find((p) => p.personId === headId);
  const victims = people.filter((p) => p.roles.includes('alleged-victim')).map((p) => p.personId);
  const rel = head
    ? (c.relationships ?? []).find(
        (r) =>
          (r.personAId === head.personId && victims.includes(r.personBId)) ||
          (r.personBId === head.personId && victims.includes(r.personAId)),
      )
    : undefined;
  const relationship = rel
    ? label('relationship-type', rel.type)
    : head?.roles[0]
      ? label('participant-role', head.roles[0])
      : null;
  const members: GridRow[] = people.map((p) => ({
    name: personName(p.person),
    dob: p.person?.birthDate ?? null,
    relationship:
      p.personId === head?.personId ? 'Self' : p.roles[0] ? label('participant-role', p.roles[0]) : null,
    caregiver: null,
  }));
  const today = now.slice(0, 10);
  const attributes = Object.fromEntries(
    people.map((p) => [
      p.personId,
      {
        age: String(ageOn(p.person?.birthDate, today) ?? ''),
        clientId: p.person?.personNumber ?? '',
        // Increment 206: the date of birth for per-person entries, before (or without) the pre-fill.
        dob: p.person?.birthDate ?? '',
      },
    ]),
  );
  const base: FormContext = {
    values: {
      now,
      // Increment 209: today's date, for date fields that default to today (Date of Referral).
      today,
      'case.number': c.caseNumber,
      'case.headOfHousehold': head ? personName(head.person) : null,
      'case.headOfHouseholdRelationship': isCps(c) ? relationship : null,
      'case.supervisor': c.supervisor.name,
      'case.ldss': user?.agencyName ?? null,
      'user.name': user?.displayName ?? null,
    },
    rows: { 'case.members': members },
    attributes,
  };
  return prefill ? mergeContext(base, prefillContext(prefill, now, label)) : base;
}

/**
 * Increment 206: host option lists from the pre-fill — the agency's jurisdictions (`org.counties`,
 * the exit survey). Empty until the pre-fill has loaded.
 */
export function prefillOptions(prefill: AssessmentContextView | null): Record<string, OptionItem[]> {
  return {
    'org.counties': (prefill?.jurisdictions ?? []).map((j) => ({ key: j.id, label: j.name })),
  };
}

/** Later values win; attributes merge per person. */
export function mergeContext(a: FormContext, b: FormContext): FormContext {
  const attributes: Record<string, Record<string, string>> = {};
  for (const src of [a.attributes ?? {}, b.attributes ?? {}])
    for (const [id, attrs] of Object.entries(src)) attributes[id] = { ...attributes[id], ...attrs };
  return {
    values: { ...a.values, ...b.values },
    rows: { ...a.rows, ...b.rows },
    attributes,
  };
}

const oneLine = (a: AssessmentContextPerson['address']): string =>
  a
    ? [a.line1, a.line2, a.city, [a.state, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : '';

/** What one person contributes: strings only (grid cells and `fillFrom` attributes). */
export function personAttributes(
  p: AssessmentContextPerson,
  today: string,
  label: Label,
): Record<string, string> {
  const code = (table: string, key: string | null | undefined) => (key ? label(table, key) : '');
  return {
    name: `${p.givenName} ${p.familyName}`,
    dob: p.birthDate ?? '',
    age: String(ageOn(p.birthDate, today) ?? ''),
    clientId: p.clientId,
    relationship: p.relationshipToHoh ?? '',
    address: p.addressConfidential ? 'Confidential address' : oneLine(p.address),
    phone: p.phone?.value ?? '',
    program: code('program-area', p.program?.programArea),
    // Increment 209: the start date of the program assignment and of the permanency plan.
    programStart: p.program?.startOn ?? '',
    subProgram: code('sub-program-area', p.program?.subProgramArea),
    permanencyPlanOn: p.permanencyPlan?.goalSetOn ?? '',
    school: p.school?.name ?? '',
    grade: code('education-level', p.school?.grade),
    permanencyPlan: code('permanency-goal', p.permanencyPlan?.primaryGoal),
    concurrentGoal: code('permanency-goal', p.permanencyPlan?.concurrentGoal),
    custody: code('legal-custody', p.custody),
    placement: p.placement?.resource ?? '',
    placementAddress: p.placement?.address ?? '',
    placementSetting: code('placement-setting', p.placement?.setting),
    placementStart: p.placement?.startOn ?? '',
    healthSummary: (p.health?.summary ?? []).map((h) => h.description).join('; '),
    medications: (p.health?.medications ?? []).map((m) => m.description).join('; '),
  };
}

/** The server pre-fill as form context: staff, head of household, case program, person rows and attributes. */
export function prefillContext(v: AssessmentContextView, now: string, label: Label): FormContext {
  const today = now.slice(0, 10);
  const attrs = new Map(v.persons.map((p) => [p.personId, personAttributes(p, today, label)]));
  const row = (p: AssessmentContextPerson): GridRow => ({ personId: p.personId, ...attrs.get(p.personId) });
  const head = v.persons.find((p) => p.personId === v.headOfHouseholdPersonId);
  const h = head ? attrs.get(head.personId) : undefined;
  const household = v.persons.filter(
    (p) => p.personRole === 'in-household' || p.roles.includes('household-member'),
  );
  const children = v.persons.filter((p) => (ageOn(p.birthDate, today) ?? 99) < 18);
  return {
    values: {
      now,
      today,
      'case.number': v.caseNumber,
      'case.type': v.recordType === 'casework.service-case' ? 'service' : 'cps',
      'case.program': v.program ? label('program-area', v.program.programArea) : null,
      'case.subProgram': v.program?.subProgramArea
        ? label('sub-program-area', v.program.subProgramArea)
        : null,
      'worker.name': v.worker?.name ?? null,
      'worker.email': v.worker?.email ?? null,
      'worker.phone': v.worker?.phone ?? null,
      'supervisor.name': v.supervisor?.name ?? null,
      'supervisor.email': v.supervisor?.email ?? null,
      'supervisor.phone': v.supervisor?.phone ?? null,
      'case.headOfHousehold': h?.['name'] ?? null,
      'hoh.name': h?.['name'] ?? null,
      'hoh.dob': h?.['dob'] || null,
      'hoh.age': h?.['age'] || null,
      'hoh.clientId': h?.['clientId'] ?? null,
      'hoh.address': h?.['address'] || null,
      'hoh.phone': h?.['phone'] || null,
    },
    rows: {
      person: v.persons.map(row),
      household: household.map(row),
      children: children.map(row),
      medications: medicationRows(children, attrs),
    },
    attributes: Object.fromEntries(attrs),
  };
}

/**
 * Increment 209 (Placement Request step 6): one row per medication of each child on the person
 * profile (empty without the health permission): `youth`, `medicationName`, `prescriber`.
 */
function medicationRows(
  children: readonly AssessmentContextPerson[],
  attrs: ReadonlyMap<string, Record<string, string>>,
): GridRow[] {
  return children.flatMap((p) =>
    (p.health?.medications ?? []).map((m) => ({
      personId: p.personId,
      youth: attrs.get(p.personId)?.['name'] ?? '',
      medicationName: m.description,
      prescriber: m.provider ?? '',
    })),
  );
}
