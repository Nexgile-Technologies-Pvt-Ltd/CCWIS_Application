import type { ExtendedCareDetails } from './internal/extended-care.js';
import { eventName } from '@ccwis/contracts';
import type { ActorContext, Tx } from '../../infrastructure/unit-of-work.js';
import { type PersonMergeHandler, repointHandler, type RepointSpec } from '../../common/person-repoint.js';

/** Public contract of the `person` module (master person index, ADR-0008). */
export interface PersonSummary {
  readonly id: string;
  readonly personNumber: string;
  /** Increment 214 (Q8): the sequence number shown on screen as "Person ID". */
  readonly personNumberSeq?: number;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly birthDateEstimated: boolean;
  readonly sex: string | null;
  readonly county: string | null;
  /** Increment 158: set when this record was merged into another person (the survivor). */
  readonly mergedIntoId?: string | null;
}

export interface PersonMatch extends PersonSummary {
  readonly score: number;
  /** Increment 128: the identifier type that matched exactly, when the match is by identifier. */
  readonly matchedOn?: string;
}

export interface RelationshipView {
  readonly id: string;
  readonly personAId: string;
  readonly personBId: string;
  readonly type: string;
  /** Increment 88: A cares for B. */
  readonly isCaregiver: boolean;
}

/**
 * Increment 283 (ADP4-37): the adopted child's new name and, when known, the adoption's finalisation
 * date ("Has the child ever been legally adopted?" = Yes with "Previous adoption date").
 */
export interface SuccessorName {
  readonly givenName: string;
  readonly familyName: string;
  readonly priorAdoptionOn?: string | null;
}

export interface PersonDirectory {
  summaries(tx: Tx, ids: readonly string[]): Promise<PersonSummary[]>;
  /**
   * Increment 164: the names other modules' search entries carry for these people ("Given
   * Family"): live people only, never a merged duplicate or a sealed birth identity.
   */
  searchNames(tx: Tx, ids: readonly string[]): Promise<Map<string, string>>;
  /**
   * A person record for another module (increment 62: the child of an incoming ICPC request). The
   * reason is recorded because the usual duplicate check is waived; a possible duplicate is merged
   * later through the person record.
   */
  register(
    tx: Tx,
    input: { givenName: string; familyName: string; birthDate: string | null; reason: string },
  ): Promise<PersonSummary>;
  relationshipsAmong(tx: Tx, ids: readonly string[]): Promise<RelationshipView[]>;
  /**
   * Break the link (increment 29, Q29-1): a new person record under the adoptive name with the
   * child's demographics but no identifiers or relationships; the birth identity is sealed.
   */
  succeed(tx: Tx, fromId: string, name: SuccessorName): Promise<string>;
  /** Recorded sibling relationships of the people, both directions (AFCARS 1355.44(b)(19); increment 33). */
  siblingsOf(tx: Tx, ids: readonly string[]): Promise<{ personId: string; siblingId: string }[]>;
  /** Health, education, prior permanency and children of the people, for AFCARS (b)(9)–(b)(16). */
  wellbeing(tx: Tx, ids: readonly string[]): Promise<PersonWellbeing[]>;
  /** Increment 173 (CJAMS SEN): Active or Historic substance-exposed newborns among the people. */
  senStatus(tx: Tx, ids: readonly string[]): Promise<Map<string, SenStatus>>;
  /** Increment 103 (CJAMS "Danger to DHS worker"): people whose worker-safety answers say yes. */
  dangerToWorker(tx: Tx, ids: readonly string[]): Promise<string[]>;
  /** Increment 149 (CJAMS relationship toast): warnings for caregivers without a marital status. */
  caregiverWarnings(tx: Tx, caregiverIds: readonly string[]): Promise<string[]>;
  /** Recorded parents of the children ("A is parent of B"; AFCARS 1355.44(c); increment 37). */
  parentsOf(tx: Tx, childIds: readonly string[]): Promise<{ childId: string; parentId: string }[]>;
  /** Coded demographics for federal reporting (AFCARS 45 CFR 1355.44(b); increment 31). */
  demographics(tx: Tx, ids: readonly string[]): Promise<PersonDemographics[]>;
  addRelationship(
    tx: Tx,
    personAId: string,
    personBId: string,
    type: string,
    /** Increment 88 (CJAMS "Is caregiver?"): A cares for B. */
    isCaregiver?: boolean,
  ): Promise<RelationshipView>;
  /**
   * Increment 114 (CJAMS Relationship tab): records "A is <type> of B", replacing any relationship
   * already recorded between the two people (in either direction).
   */
  setRelationship(
    tx: Tx,
    personAId: string,
    personBId: string,
    type: string,
    isCaregiver: boolean,
  ): Promise<RelationshipView>;
  /** Identifier types each person has on record (not the values), for completeness checks. */
  identifierTypes(tx: Tx, personIds: readonly string[]): Promise<Map<string, string[]>>;
  /** Adds a health record another module observed (a hospital stay; increment 20); returns its id. */
  addHealthEvent(tx: Tx, personId: string, event: HealthEvent): Promise<string>;
  /**
   * Sets the end date of a health record added by addHealthEvent; on a hospitalization it is also
   * the discharge date in the structured details (increment 230).
   */
  endHealthEvent(tx: Tx, personId: string, recordId: string, toOn: string): Promise<void>;
}
/** Increment 173 (CJAMS SEN): a flagged person's status and the day the flag was last set. */
export interface SenStatus {
  readonly status: 'active' | 'historic';
  readonly flaggedOn: string | null;
}
export interface PersonDemographics {
  readonly id: string;
  readonly birthDate: string | null;
  readonly birthDateEstimated: boolean;
  readonly sex: string | null;
  readonly races: readonly string[];
  readonly ethnicity: string | null;
  /** Free text; any value means a recorded tribal membership (AFCARS (c)(3)–(c)(4)). */
  readonly tribalAffiliation: string | null;
  readonly deathDate: string | null;
  /** Increment 176: the primary citizenship (CJAMS Removal Start Date Checklist). */
  readonly citizenship?: string | null;
}
/** What AFCARS 1355.44(b)(9)–(b)(16) need about a child (increment 36). */
export interface PersonWellbeing {
  readonly id: string;
  readonly health: readonly {
    /** Increment 242: the health record's id (for endHealthEvent). */
    id?: string;
    type: string;
    afcarsCondition: string | null;
    fromOn: string | null;
    toOn: string | null;
    /** Video 10 validation (216): an examination's nature of exam (code health-exam-nature). */
    examNature?: string | null;
  }[];
  readonly education: readonly {
    enrollment: string | null;
    level: string | null;
    iep: boolean;
    /** Increment 155: CJAMS "Special Education?" yes or no; before 155 only the IEP flag. */
    specialEducation?: string | null;
    fromOn: string | null;
    toOn: string | null;
  }[];
  /** Recorded children of the person ("A is parent of B"). */
  readonly childIds: readonly string[];
  readonly priorAdoption: string | null;
  readonly priorAdoptionOn: string | null;
  readonly priorAdoptionIntercountry: boolean | null;
  readonly priorGuardianship: string | null;
  readonly priorGuardianshipOn: string | null;
}
export interface HealthEvent {
  readonly type: string;
  readonly description: string;
  readonly provider?: string | null | undefined;
  readonly fromOn: string;
  /** Increment 176: a diagnosed condition's AFCARS category and its end, from the removal form. */
  readonly afcarsCondition?: string | null | undefined;
  readonly toOn?: string | null | undefined;
  /** Increment 230 (OOH-D-46): structured details (stored in `health_record.details`). */
  readonly details?: HealthDetails | undefined;
}
/**
 * Increment 230 (OOH-D-46): a health record's structured details by kind. Only `hospitalization`
 * so far (a record of type `hospitalization`); the other health sub-sections (216) add keys here.
 */
export interface HealthDetails {
  readonly hospitalization?: HospitalizationDetails | undefined;
  /**
   * Video 10 validation (increments 216–218): the other Health sub-sections' own fields, keyed by
   * the sub-section kind (`examination`, `medication`, … in `@ccwis/contracts` HEALTH_SUBSECTIONS).
   */
  readonly [kind: string]: Readonly<Record<string, unknown>> | HospitalizationDetails | undefined;
}
/**
 * The Health › Hospitalization grid and view. Dates are local dates (YYYY-MM-DD, the agency's time
 * zone); coded values are keys of the named code tables. A record has the ER visit date, the
 * admission date, or both. No discharge date means the stay is still open.
 */
export interface HospitalizationDetails {
  readonly erVisitOn?: string | undefined;
  readonly admittedOn?: string | undefined;
  readonly hospitalName: string;
  /** Code table `hospitalization-type` (medical, psychiatric, other). */
  readonly hospitalizationType?: string | undefined;
  readonly overstay: 'yes' | 'no';
  readonly dischargedOn?: string | undefined;
  /** Code table `hospitalization-reason`. */
  readonly reason?: string | undefined;
  readonly overstayStartOn?: string | undefined;
  /** Code table `overstay-reason`. */
  readonly overstayReason?: string | undefined;
  /** The living arrangement (casework) that recorded the stay, when it came from an approval. */
  readonly livingArrangementId?: string | undefined;
}
export const PERSON_DIRECTORY = Symbol('PERSON_DIRECTORY');

/** Increment 170: what Title IV-E eligibility inherits from a person record. */
export interface PersonEligibilityFacts {
  readonly id: string;
  /** yes-no-unknown, or null. */
  readonly usCitizen: string | null;
  readonly safeHavenBaby: boolean;
  /** The current physical address on one line; a confidential address is not given out. */
  readonly address: string | null;
  /** Finance › Income records; amounts in integer cents. */
  readonly incomes: readonly {
    source: string;
    employer: string | null;
    amountCents: number;
    frequency: string;
    fromOn: string | null;
    toOn: string | null;
    verifiedOn: string | null;
  }[];
}
export interface PersonEligibilityReader {
  eligibilityFacts(tx: Tx, ids: readonly string[]): Promise<PersonEligibilityFacts[]>;
  /** Increment 171: the 18–21 conditions met today (person › 18-21 tab), or null outside those ages. */
  extendedConditions(
    tx: Tx,
    personId: string,
    birthDate: string | null,
    today: string,
  ): Promise<{
    anyMet: boolean;
    conditions: readonly { key: string; met: boolean; source: string | null }[];
    /** Increment 183 (FD 12 img15): the current records behind the conditions. */
    details: ExtendedCareDetails;
  } | null>;
}
export const PERSON_ELIGIBILITY = Symbol('PERSON_ELIGIBILITY');

/** Increment 159: one configured person record (a profile tab record) for another module. */
export interface PersonRecord {
  readonly personId: string;
  readonly kind: string;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly completedAt: string;
}
/** Increment 159 (NYTD 1356.81–1356.83): the configured person records of some kinds, all people. */
export interface PersonRecordsReader {
  recordsOfKinds(tx: Tx, kinds: readonly string[]): Promise<PersonRecord[]>;
}
export const PERSON_RECORDS = Symbol('PERSON_RECORDS');

/** Age in whole years on a date (both `YYYY-MM-DD`). */
export function ageOn(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = onDate.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** Increment 88: opening program assignments for the people on a case (CJAMS program assignments). */
export interface OpenProgramAssignments {
  readonly recordType: 'investigation.case' | 'casework.service-case';
  readonly recordId: string;
  readonly personIds: readonly string[];
  readonly programArea: string;
  readonly subProgramArea?: string | null | undefined;
}
export interface ProgramAssignments {
  open(tx: Tx, input: OpenProgramAssignments): Promise<void>;
  /**
   * Increment 118 (CJAMS pathway change): every open assignment on the record moves to another
   * program (the old one ends "moved to another program", a new one starts today).
   */
  moveAll(
    tx: Tx,
    input: {
      recordType: OpenProgramAssignments['recordType'];
      recordId: string;
      programArea: string;
      subProgramArea?: string | null | undefined;
    },
  ): Promise<number>;
  /**
   * Increment 145 (CJAMS Assign Service Case: the supervisor sets Program Area and Sub Area at
   * approval): the assignments the case opened today take that program, in place (no history).
   * Returns how many changed.
   */
  setOpening(
    tx: Tx,
    input: {
      recordType: OpenProgramAssignments['recordType'];
      recordId: string;
      programArea: string;
      subProgramArea: string | null;
    },
  ): Promise<number>;
  /**
   * Increment 176 (CJAMS removal approval, FD 15 ¶152-154): opens one program for one person from a
   * date, unless that program is already open for the person on the record.
   */
  startFor?(
    tx: Tx,
    input: {
      recordType: OpenProgramAssignments['recordType'];
      recordId: string;
      personId: string;
      programArea: string;
      subProgramArea: string | null;
      startOn: string;
    },
  ): Promise<boolean>;
  /**
   * Increment 266 (GAP2-31, ADP4-12): ends one person's open assignments in one program on the record
   * on a date (validated end reason; each end audited). Returns the ids ended.
   */
  endFor?(
    tx: Tx,
    input: {
      recordType: OpenProgramAssignments['recordType'];
      recordId: string;
      personId: string;
      programArea: string;
      endOn: string;
      endReason: string;
    },
  ): Promise<string[]>;
  /** Increment 118 (CJAMS case closure: assignments are end-dated): ends every open assignment on the record. */
  endAll(
    tx: Tx,
    input: { recordType: OpenProgramAssignments['recordType']; recordId: string; endReason: string },
  ): Promise<number>;
  /**
   * Increment 201 (assessment gating, A-3): the program areas of the record's open assignments (the
   * areas its people are served under today), distinct.
   */
  areasOn?(tx: Tx, recordType: string, recordId: string): Promise<string[]>;
  /**
   * Increment 234 (OOH-25): the program areas each of these people is open in on the record today
   * (a person with none is left out of the map).
   */
  openAreasOf?(
    tx: Tx,
    recordType: string,
    recordId: string,
    personIds: readonly string[],
  ): Promise<Map<string, string[]>>;
}
export const PROGRAM_ASSIGNMENTS = Symbol('PROGRAM_ASSIGNMENTS');

export { labelledRelationships, type LabelledRelationship } from './internal/relationship-labels.js';
/** Increment 213 (C-1.2, C-1.3): the shared person card, the person groups and the quick person log. */
export * from './internal/person-cards-port.js';

/**
 * Increment 158 (F5, person merge and unmerge): every module that holds person ids registers a
 * handler at start-up (onModuleInit) that re-points ITS OWN tables from the merged person to the
 * survivor, inside the merging transaction, and restores them on an unmerge. Build one from
 * declarative specs with `repointHandler` (common/person-repoint.ts).
 */
export interface PersonMergeRegistry {
  register(handler: PersonMergeHandler): void;
}
export const PERSON_MERGE_REGISTRY = Symbol('PERSON_MERGE_REGISTRY');
/** Increment 158: merge and unmerge directly (supervisors and administrators). */
export const PERSON_MERGE_PERMISSION = 'person.person.merge';
/** Increment 158: the approval kind of a caseworker's merge request. */
export const PERSON_MERGE_KIND = 'person.merge';
/** Increment 158: published after the merge's rows moved (indexers and other read models). */
export const PERSON_EVENTS = {
  merged: eventName('person', 'Person', 'Merged'),
  unmerged: eventName('person', 'Person', 'Unmerged'),
} as const;
/**
 * The Nest provider a module adds to register its specs at start-up (it runs once the registry
 * exists, before the application listens): `providers: [personMergeProvider('casework', SPECS)]`.
 */
export const personMergeProvider = (module: string, specs: readonly RepointSpec[]) => ({
  provide: `person-merge:${module}`,
  inject: [PERSON_MERGE_REGISTRY],
  useFactory: (registry: PersonMergeRegistry) => {
    registry.register(repointHandler(module, specs));
    return module;
  },
});
export {
  type MergeMove,
  type MergePair,
  type PersonMergeHandler,
  type RepointSpec,
  repointHandler,
} from '../../common/person-repoint.js';
export type { ExtendedCareDetail, ExtendedCareDetails } from './internal/extended-care.js';

/** Increment 204: health and confidential addresses are read only with this permission (as on the profile). */
export const PERSON_SENSITIVE_READ = 'person.sensitive.read';
/** Increment 204 (A-15, A-16): what an assessment pre-fills from a person record. */
export interface PersonPrefill {
  readonly personId: string;
  /** The current address; null when none, or when confidential and the caller may not see it. */
  readonly address: {
    line1: string;
    line2: string | null;
    city: string;
    state: string | null;
    postalCode: string | null;
    county: string | null;
  } | null;
  readonly addressConfidential: boolean;
  /** The preferred current phone (cell, home or work; never e-mail). */
  readonly phone: { type: string; value: string } | null;
  readonly school: { name: string; grade: string | null } | null;
  /** Null unless the caller may see health: current conditions and allergies, and medications. */
  readonly health: {
    summary: readonly { type: string; description: string }[];
    medications: readonly { description: string; psychotropic: boolean; provider: string | null }[];
  } | null;
}
export interface ProgramAssignmentFact {
  /** Increment 237 (OOH-41 "program name"): the assignment a service log names. */
  readonly id?: string;
  readonly personId: string;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  readonly startOn: string;
}
export interface PersonPrefillReader {
  prefill(
    tx: Tx,
    ids: readonly string[],
    access: { readonly health: boolean; readonly confidentialAddress: boolean },
  ): Promise<PersonPrefill[]>;
  /** Program assignments open today on a CPS or service case, newest first. */
  openAssignments(tx: Tx, recordType: string, recordId: string): Promise<ProgramAssignmentFact[]>;
}
export const PERSON_PREFILL = Symbol('PERSON_PREFILL');

/**
 * Increment 207: the outcome of an approved Best Interest Determination for Educational Placement,
 * recorded on the child's Education record (a row of its Best Interest Determination grid).
 */
export interface BestInterestOutcome {
  readonly personId: string;
  /** A `best-interest-determination` key: remain or transfer. */
  readonly determination: string;
  readonly meetingOn: string | null;
  /** The day it was decided (the approval), `YYYY-MM-DD`: the row's date. */
  readonly decidedOn: string;
  /** The school the determination names (or the current school); used for a new Education record. */
  readonly school: string | null;
  /** The row's placement information (shown in the grid). */
  readonly note: string;
  /** Where it came from (the assessment), for the audit entry. */
  readonly source: { readonly assessmentId: string; readonly template: string };
}
export interface PersonEducationWriter {
  recordBestInterest(tx: Tx, outcome: BestInterestOutcome): Promise<{ recordId: string; created: boolean }>;
}
export const PERSON_EDUCATION = Symbol('PERSON_EDUCATION');

/** Increment 240 (B14 SELF-CARE & HEALTH): one current health record (no end date). */
export interface PersonHealthRecord {
  /** A `health-record-type` key (condition, allergy, medication, insurance, provider, …). */
  readonly type: string;
  readonly description: string;
  readonly provider: string | null;
  readonly fromOn: string | null;
}
/**
 * Increment 240: a person's current health records of some types, oldest first. The caller checks
 * `PERSON_SENSITIVE_READ` first; each read is audited (`person.sensitive-viewed`, with the purpose).
 */
export interface PersonHealthReader {
  current(tx: Tx, personId: string, types: readonly string[], purpose: string): Promise<PersonHealthRecord[]>;
  /**
   * The current records of these types for several people, by person, without an audit entry: for a
   * caller that discloses them later (the CCWIS Field briefcase) and audits each disclosure itself as
   * `person.sensitive-viewed`. The caller checks `PERSON_SENSITIVE_READ` first.
   */
  currentOf(
    tx: Tx,
    personIds: readonly string[],
    types: readonly string[],
  ): Promise<Map<string, PersonHealthRecord[]>>;
}
export const PERSON_HEALTH = Symbol('PERSON_HEALTH');

/**
 * C19 (CCWIS Field mobile app, MOB-GEO-02, MOB-GEO-03): where each person's current address is, when
 * known. A confidential address has none (it is never sent to the address provider). An address
 * not looked up yet, or changed since, is looked up in the background when geocoding is on, so it
 * comes with a later call.
 */
export interface PersonCoordinates {
  forPeople(actor: ActorContext, personIds: readonly string[]): Promise<Map<string, Coordinates>>;
}
export interface Coordinates {
  readonly latitude: number;
  readonly longitude: number;
}
export const PERSON_COORDINATES = Symbol('PERSON_COORDINATES');
