import type { Tx } from '../infrastructure/unit-of-work.js';
import type { OrgUnitReader } from '../modules/platform/platform.api.js';
import { type Jurisdiction, jurisdictions } from './jurisdictions.js';
import type { UserDirectory } from '../modules/authz/authz.api.js';
import {
  labelledRelationships,
  PERSON_SENSITIVE_READ,
  type LabelledRelationship,
  type PersonDirectory,
  type PersonPrefill,
  type PersonPrefillReader,
  type PersonSummary,
  type ProgramAssignmentFact,
} from '../modules/person/person.api.js';
import type { DefinitionReader } from '../modules/workflow/workflow.api.js';

/**
 * Increment 204 (A-15, A-16, B-16): the one assessment pre-fill context of a CPS case and a service
 * case. It is served by `GET …/cases/:id/assessment-context` (not inside the case view, so the case
 * view stays lean); the web turns it into the form context (`shared/assessment-context.ts`).
 */
export interface StaffContact {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  /** Increment 222 (Q12): the directory's work phone number (no extension, so it fills phone fields). */
  readonly phone: string | null;
}

/** What a service case knows about a child in care; null on a CPS case. */
export interface CareFacts {
  readonly permanencyPlan: {
    primaryGoal: string;
    concurrentGoal: string | null;
    goalSetOn: string;
    targetOn: string | null;
  } | null;
  /** Code value legal-custody of the current removal. */
  readonly custody: string | null;
  readonly placement: {
    resource: string;
    address: string | null;
    setting: string;
    startOn: string;
  } | null;
}

export interface AssessmentContextPerson extends Omit<PersonPrefill, 'personId'>, CareFacts {
  readonly personId: string;
  readonly clientId: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly sex: string | null;
  readonly roles: readonly string[];
  readonly personRole: string | null;
  /** What the person is to the head of household ("Self" for the head), from the relationships. */
  readonly relationshipToHoh: string | null;
  readonly program: Omit<ProgramAssignmentFact, 'personId'> | null;
}

export interface AssessmentContextView {
  readonly recordType: 'investigation.case' | 'casework.service-case';
  readonly caseId: string;
  readonly caseNumber: string;
  readonly worker: StaffContact | null;
  readonly supervisor: StaffContact | null;
  readonly headOfHouseholdPersonId: string | null;
  readonly program: { programArea: string; subProgramArea: string | null } | null;
  readonly persons: readonly AssessmentContextPerson[];
  /** Whether health was included (the caller holds `person.sensitive.read`). */
  readonly healthIncluded: boolean;
  /** Increment 206: the agency's jurisdictions (option list `org.counties`, the exit survey). */
  readonly jurisdictions?: readonly Jurisdiction[];
}

export interface AssessmentContextInput {
  readonly recordType: AssessmentContextView['recordType'];
  readonly caseId: string;
  readonly caseNumber: string;
  readonly workerId: string | null;
  readonly supervisorId: string | null;
  readonly headOfHouseholdPersonId: string | null;
  readonly program: AssessmentContextView['program'];
  readonly members: readonly { personId: string; roles: readonly string[]; personRole: string | null }[];
  readonly caps: readonly string[];
  /** Service case only: permanency, custody and placement per child. */
  readonly care?: (personIds: readonly string[]) => Promise<ReadonlyMap<string, CareFacts>>;
}

export interface AssessmentContextDeps {
  readonly persons: PersonDirectory;
  readonly prefill: PersonPrefillReader;
  readonly users: UserDirectory;
  readonly defs: DefinitionReader;
  /** Increment 206: the organisation units, for the jurisdiction list. */
  readonly orgUnits?: OrgUnitReader;
}

const NO_CARE: CareFacts = { permanencyPlan: null, custody: null, placement: null };

/** Reads the parts through the module ports and assembles the context. */
export async function assessmentContextOf(
  tx: Tx,
  deps: AssessmentContextDeps,
  input: AssessmentContextInput,
): Promise<AssessmentContextView> {
  const ids = input.members.map((m) => m.personId);
  const health = input.caps.includes(PERSON_SENSITIVE_READ);
  const summaries = await deps.persons.summaries(tx, ids);
  const staff = await deps.users.profiles(tx, [input.workerId ?? '', input.supervisorId ?? '']);
  const contact = (id: string | null): StaffContact | null => {
    const p = id ? staff[id] : undefined;
    return id && p ? { id, name: p.name, email: p.email ?? null, phone: p.phone ?? null } : null;
  };
  const view = assembleAssessmentContext({
    input,
    worker: contact(input.workerId),
    supervisor: contact(input.supervisorId),
    summaries,
    relationships: await labelledRelationships(tx, deps.defs, deps.persons, summaries),
    prefill: await deps.prefill.prefill(tx, ids, { health, confidentialAddress: health }),
    assignments: await deps.prefill.openAssignments(tx, input.recordType, input.caseId),
    care: input.care ? await input.care(ids) : new Map(),
    health,
  });
  return deps.orgUnits ? { ...view, jurisdictions: await jurisdictions(tx, deps.orgUnits) } : view;
}

/** Pure: joins the parts per person (exported for the unit test). */
export function assembleAssessmentContext(parts: {
  input: AssessmentContextInput;
  worker: StaffContact | null;
  supervisor: StaffContact | null;
  summaries: readonly PersonSummary[];
  relationships: readonly Pick<LabelledRelationship, 'personAId' | 'personBId' | 'aToB' | 'bToA'>[];
  prefill: readonly PersonPrefill[];
  assignments: readonly ProgramAssignmentFact[];
  care: ReadonlyMap<string, CareFacts>;
  health: boolean;
}): AssessmentContextView {
  const { input } = parts;
  const hoh = input.members.some((m) => m.personId === input.headOfHouseholdPersonId)
    ? input.headOfHouseholdPersonId
    : null;
  const toHoh = (personId: string): string | null => {
    if (!hoh) return null;
    if (personId === hoh) return 'Self';
    const r = parts.relationships.find(
      (x) =>
        (x.personAId === personId && x.personBId === hoh) ||
        (x.personBId === personId && x.personAId === hoh),
    );
    return r ? (r.personAId === personId ? r.aToB : r.bToA) : null;
  };
  const persons = input.members.flatMap((m): AssessmentContextPerson[] => {
    const s = parts.summaries.find((x) => x.id === m.personId);
    if (!s) return [];
    const pre = parts.prefill.find((x) => x.personId === m.personId);
    const a = parts.assignments.find((x) => x.personId === m.personId);
    return [
      {
        personId: m.personId,
        clientId: s.personNumber,
        givenName: s.givenName,
        familyName: s.familyName,
        birthDate: s.birthDate,
        sex: s.sex,
        roles: m.roles,
        personRole: m.personRole,
        relationshipToHoh: toHoh(m.personId),
        address: pre?.address ?? null,
        addressConfidential: pre?.addressConfidential ?? false,
        phone: pre?.phone ?? null,
        school: pre?.school ?? null,
        health: parts.health ? (pre?.health ?? { summary: [], medications: [] }) : null,
        program: a
          ? { programArea: a.programArea, subProgramArea: a.subProgramArea, startOn: a.startOn }
          : null,
        ...(parts.care.get(m.personId) ?? NO_CARE),
      },
    ];
  });
  return {
    recordType: input.recordType,
    caseId: input.caseId,
    caseNumber: input.caseNumber,
    worker: parts.worker,
    supervisor: parts.supervisor,
    headOfHouseholdPersonId: hoh,
    // A CPS case has no program of its own: the latest open assignment on it stands for it.
    program:
      input.program ??
      (parts.assignments[0]
        ? {
            programArea: parts.assignments[0].programArea,
            subProgramArea: parts.assignments[0].subProgramArea,
          }
        : null),
    persons,
    healthIncluded: parts.health,
  };
}
