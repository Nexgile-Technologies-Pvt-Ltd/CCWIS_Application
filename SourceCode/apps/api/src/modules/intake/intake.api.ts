import { eventName } from '@ccwis/contracts';
import type { Tx } from '../../infrastructure/unit-of-work.js';

/** Public contract of the `intake` module: reports, participants, allegations, screening. */
export interface ParticipantView {
  readonly id: string;
  readonly personId: string;
  readonly roles: readonly string[];
  readonly relationshipToVictim: string | null;
  readonly headOfHousehold: boolean;
  /** Increment 143 (CJAMS Person Role*): in-household or other; null on persons added before 143. */
  readonly personRole: string | null;
}

export interface AllegationView {
  readonly id: string;
  readonly victimParticipantId: string;
  readonly maltreatorParticipantId: string;
  readonly type: string;
  /** Increment 86: the SDM item under the type (null when not chosen). */
  readonly subtype: string | null;
  readonly incidentDate: string | null;
  readonly injuryDetails: string | null;
  /** CPS-038: where this allegation happened (null on allegations recorded before). */
  readonly incidentLocation?: string | null;
  readonly incidentAddress?: string | null;
}

export interface ReportFacts {
  readonly id: string;
  readonly reportNumber: string;
  readonly receivedAt: Date;
  readonly narrative: string | null;
  readonly participants: readonly ParticipantView[];
  readonly allegations: readonly AllegationView[];
  /** Increment 101 (finding notices): who reported, and whether they are a mandated reporter. */
  readonly reporter?: { name: string | null; mandated: boolean; anonymous: boolean; unknown: boolean };
}

/** Read access for other modules (investigation reads the allegations it must find on). */
/** A report received after another one that names one of the same people (retention holds). */
export interface LaterReport {
  readonly id: string;
  readonly reportNumber: string;
  readonly receivedAt: Date;
}

/**
 * What a case's Summary tab shows about its intake (increment 103; CJAMS case SUMMARY tab): the
 * report, how it came in, the reporter (null when anonymous or unknown), the head of household and
 * the narrative.
 */
export interface IntakeSummary {
  readonly reportId: string;
  readonly reportNumber: string;
  readonly receivedAt: string;
  readonly channel: string;
  readonly purpose: string;
  readonly restricted: boolean;
  readonly narrative: string | null;
  readonly reporter: {
    readonly name: string | null;
    readonly role: string | null;
    readonly organization: string | null;
    readonly phone: string | null;
    readonly email: string | null;
    readonly address: string | null;
    /** Video 1 f0081 (case SUMMARY, Reporter Details): the reporter's title and phone extension. */
    readonly title?: string | null;
    readonly phoneExt?: string | null;
  } | null;
  /** Video 1 f0081 (case SUMMARY "System Created Date"): when the intake record was created. */
  readonly createdAt?: string;
  /** Video 1 f0242 (Maltreatment Allegation): the intake's incident location, the allegation's default. */
  readonly incidentLocation?: string | null;
  readonly headOfHouseholdPersonId: string | null;
  /**
   * Demo validation video 3 (C-190, case SUMMARY "Service Type: Request For Services / Service
   * Subtype: In Home Services"): the request types and in-home sub-types of a request for services
   * (empty for every other purpose).
   */
  readonly requestTypes: readonly string[];
  readonly requestSubTypes: readonly string[];
  /** Increment 181 (CJAMS case Persons "Quick Person History", v1 f0082): the intake's quick persons. */
  readonly quickPersons: readonly {
    readonly id: string;
    readonly givenName: string;
    readonly familyName: string;
    readonly roles: readonly string[];
    readonly resolvedPersonId: string | null;
  }[];
}

/** A report about the same people and the case it opened, for the case banner (increment 105). */
export interface RelatedReport {
  readonly reportId: string;
  readonly reportNumber: string;
  readonly receivedAt: string;
  readonly purpose: string;
  readonly decision: string | null;
  readonly investigationId: string | null;
  readonly serviceCaseId: string | null;
}

export interface IntakeReader {
  facts(tx: Tx, reportId: string): Promise<ReportFacts>;
  /** Increment 103: the intake as a case's Summary tab shows it. */
  summary(tx: Tx, reportId: string): Promise<IntakeSummary>;
  /** Increment 105 (CJAMS "Related cases"): other decided reports naming any of the people, with their cases. */
  relatedReports(
    tx: Tx,
    personIds: readonly string[],
    excludeReportId: string | null,
  ): Promise<RelatedReport[]>;
  /** Submitted reports received after `after` that involve any of the people (not drafts). */
  laterReportsInvolving(tx: Tx, personIds: readonly string[], after: Date): Promise<LaterReport[]>;
  /** Increment 134 (F2-b): which of these reports are restricted (their cases inherit it). */
  restricted(tx: Tx, reportIds: readonly string[]): Promise<Set<string>>;
  /** Increment 141: the reports naming the person (drafts too), with the investigation each opened. */
  reportsOfPerson(tx: Tx, personId: string): Promise<PersonReport[]>;
  /** Increment 157: per report, what the CJAMS dashboard case grids show about the intake. */
  listFacts(tx: Tx, reportIds: readonly string[]): Promise<Map<string, ReportListFacts>>;
  /** Increment 189 (CC-10, Case Connect): the SDM screening of the reports, oldest first. */
  sdmScreenings?(tx: Tx, reportIds: readonly string[]): Promise<SdmScreening[]>;
}
/** Increment 189 (CC-10): a report's SDM screening as a connected service case shows it. */
export interface SdmScreening {
  readonly reportId: string;
  readonly reportNumber: string;
  /** The SDM screening tool was completed. */
  readonly recorded: boolean;
  /** screening-recommendation codes. */
  readonly recommendedDecision: string | null;
  readonly decision: string | null;
  readonly pathway: string | null;
  readonly responseHours: number | null;
  readonly decidedAt: string | null;
  /** maltreatment-type and its SDM sub-type, per allegation (distinct). */
  readonly items: readonly { type: string; subtype: string | null }[];
}
/** Increment 157 (CJAMS dashboard grids): number, received, purpose, jurisdiction, head of household. */
export interface ReportListFacts {
  readonly reportNumber: string;
  readonly receivedAt: Date;
  readonly purpose: string;
  /** The jurisdiction the intake was recorded for (CJAMS JURISDICTION); null when not recorded. */
  readonly county: string | null;
  readonly headOfHouseholdPersonId: string | null;
}
export interface PersonReport {
  readonly reportId: string;
  readonly investigationId: string | null;
}
export const INTAKE_READER = Symbol('INTAKE_READER');

export interface OpenInvestigation {
  readonly reportId: string;
  readonly pathway: string;
  readonly workerId: string;
  readonly supervisorId: string;
  readonly responseHours: number;
  readonly responseRuleRef: string;
  /** Increment 143: personRole is the intake's CJAMS Person Role (in-household or other), null if not recorded. */
  readonly participants: readonly {
    personId: string;
    roles: readonly string[];
    personRole?: string | null;
  }[];
}

/**
 * What intake needs from the investigation module, owned here (dependency inversion) so that
 * intake does not import investigation; investigation binds its implementation at start-up.
 */
export interface InvestigationPort {
  open(tx: Tx, input: OpenInvestigation): Promise<{ id: string; caseNumber: string }>;
  cancel(tx: Tx, investigationId: string, reason: string): Promise<void>;
  /** Increment 98 (CPS history clearance): case number, disposition and finding per intake allegation. */
  history(tx: Tx, investigationIds: readonly string[]): Promise<Map<string, InvestigationOutcome>>;
}

/** What an investigation concluded, for the history clearance (increment 98). */
export interface InvestigationOutcome {
  readonly caseNumber: string;
  readonly disposition: string | null;
  /** The finding on each intake allegation, by allegation id. */
  readonly findings: ReadonlyMap<string, string>;
}
export interface InvestigationPortBinding {
  bind(port: InvestigationPort): void;
}
export const INVESTIGATION_PORT_BINDING = Symbol('INVESTIGATION_PORT_BINDING');

export interface OpenServiceCase {
  readonly reportId: string;
  /** Case type for casework.case-config (e.g. in-home). */
  readonly caseType: string;
  /** Sub-program chosen at intake (kinship navigation formal or informal); else the case type's. */
  readonly subProgramArea?: string | undefined;
  readonly supervisorId: string;
  /** Optional at screen-in: without a worker the case waits "to be assigned" with the supervisor. */
  readonly workerId?: string | undefined;
  /** Increment 174: the intake's response time (risk of harm, SEN 48 hours), where the case type runs one. */
  readonly responseHours?: number | undefined;
  /** Increment 143: personRole is the intake's CJAMS Person Role (in-household or other), null if not recorded. */
  readonly participants: readonly {
    personId: string;
    roles: readonly string[];
    personRole?: string | null;
  }[];
  /** Increment 190 (ROH-27): the intake's quick person cards not yet searched and added. */
  readonly quickPersons?: readonly {
    quickPersonId: string;
    givenName: string;
    familyName: string;
    birthDate: string | null;
    age: number | null;
    sex: string | null;
    roles: readonly string[];
  }[];
}

/** What intake needs from the casework module (service cases), owned here like InvestigationPort. */
export interface ServiceCasePort {
  open(tx: Tx, input: OpenServiceCase): Promise<{ id: string; caseNumber: string }>;
  cancel(tx: Tx, serviceCaseId: string, reason: string): Promise<void>;
}
export interface ServiceCasePortBinding {
  bindServiceCase(port: ServiceCasePort): void;
}
export const SERVICE_CASE_PORT_BINDING = Symbol('SERVICE_CASE_PORT_BINDING');

export const INTAKE_EVENTS = {
  reportSubmitted: eventName('intake', 'Report', 'Submitted'),
  reportScreenedIn: eventName('intake', 'Report', 'ScreenedIn'),
  reportScreenedOut: eventName('intake', 'Report', 'ScreenedOut'),
  reportReturned: eventName('intake', 'Report', 'Returned'),
  reportOverridden: eventName('intake', 'Report', 'Overridden'),
  /** CPS-040: a draft the worker deleted (kept, marked deleted). */
  reportDeleted: eventName('intake', 'Report', 'Deleted'),
} as const;
