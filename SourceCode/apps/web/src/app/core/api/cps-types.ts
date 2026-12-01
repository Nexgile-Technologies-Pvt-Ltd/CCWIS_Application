/** Intake and CPS case view types (split from ccwis-api.ts, increment 93). */
import type { CaseAssignment, ChangeEntry, RelatedReport } from './case-record-types';
import type { HistoryEntry, PersonSummary, TimerView } from './common-types';
import type { ReportFieldsView } from './intake-types';
import type { ContactNote, ContactNoteSettings } from '../../shared/contact-notes/contact-note';

export interface PersonMatch extends PersonSummary {
  readonly score: number;
  /** Increment 128: the identifier type that matched exactly. */
  readonly matchedOn?: string;
}
export interface ReportParticipant {
  readonly id: string;
  readonly personId: string;
  readonly roles: string[];
  readonly relationshipToVictim: string | null;
  readonly headOfHousehold?: boolean;
  /** Increment 143 (CJAMS Person Role*): in-household or other; null before increment 143. */
  readonly personRole?: string | null;
  readonly person: PersonSummary | null;
}
export interface Allegation {
  readonly id: string;
  readonly victimParticipantId: string;
  readonly maltreatorParticipantId: string;
  readonly type: string;
  readonly incidentDate: string | null;
  readonly subtype?: string | null;
  /** CPS-038: where this allegation happened. */
  readonly incidentLocation?: string | null;
  readonly incidentAddress?: string | null;
}
export interface Screening {
  readonly responseHours: number;
  /** Pathway code (configurable, e.g. ir, ar, roh) and its configured name. */
  readonly pathway: string;
  readonly pathwayLabel: string;
  readonly onlyRiskOfHarm: boolean;
  readonly ruleRef: string;
  readonly reasons: string[];
  /** Increment 85: screen-in, screen-out or non-cps (screening-recommendation code table). */
  readonly recommendation?: string;
}
export interface ReportView extends ReportFieldsView {
  readonly id: string;
  /** Increment 126 (CJAMS): the intake worker's recommendation where no screening tool applies. */
  readonly workerRecommendation?: string | null;
  readonly workerRecommendationNote?: string | null;
  /** Increment 126 (CJAMS intake comments), newest first. */
  readonly comments?: { id: string; body: string; createdAt: string; authorName: string }[];
  /** Increment 126 (CJAMS SDM AUDIT): each save of the screening tool, newest first. */
  readonly sdmHistory?: { at: string; actorName: string; workerRequest: string | null }[];
  /** Increment 125 (CJAMS Decision history). */
  readonly decisions?: import('./common-types').DecisionHistoryRow[];
  /** Increment 114 (CJAMS Relationship tab): relationships among the people, labelled both ways. */
  readonly relationships?: {
    id: string;
    personAId: string;
    personBId: string;
    type: string;
    aToB: string;
    bToA: string;
    isCaregiver: boolean;
  }[];
  /** Increment 98 (CJAMS): quick person cards and intake contacts. */
  readonly quickPersons?: {
    id: string;
    givenName: string;
    familyName: string;
    birthDate: string | null;
    age: number | null;
    sex: string | null;
    roles: string[];
    resolvedPersonId: string | null;
  }[];
  readonly intakeContacts?: {
    id: string;
    occurredAt: string;
    type: string;
    method: string;
    contactName: string;
    participantIds: string[];
    summary: string;
  }[];
  /** Increment 87 (CJAMS intake record). */
  readonly reporterRole?: string | null;
  readonly reporterUnknown?: boolean;
  readonly acknowledgementLetter?: boolean;
  readonly incidentDateApproximate?: boolean;
  readonly restricted?: boolean;
  readonly reporterDetails?: Readonly<Record<string, string | null>> | null;
  readonly version: number;
  readonly reportNumber: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly receivedAt: string;
  readonly channel: string;
  readonly reporterName: string | null;
  readonly reporterRelationship: string | null;
  readonly reporterMandated: boolean;
  readonly anonymous: boolean;
  readonly incidentDate: string | null;
  readonly incidentLocation: string | null;
  /** CPS-012: the street address of the alleged incident. */
  readonly incidentAddress?: string | null;
  readonly county: string | null;
  readonly narrative: string | null;
  readonly immediateCriteria: string[];
  readonly childFatality: boolean;
  readonly traffickingConcern: boolean;
  readonly providerInvolved: boolean;
  readonly screenerId: string;
  readonly screener: string;
  readonly submittedDelayReason: string | null;
  readonly recommendedPathway: string | null;
  readonly recommendedResponseHours: number | null;
  readonly screeningRuleRef: string | null;
  readonly decision: string | null;
  readonly decisionReason: string | null;
  readonly decidedByName: string | null;
  readonly decisionLateAt?: string | null;
  readonly investigationId: string | null;
  readonly serviceCaseId: string | null;
  readonly participants: ReportParticipant[];
  readonly allegations: Allegation[];
  readonly screening: Screening | null;
  /** Intake purpose (configurable) and what it configures. */
  readonly purpose: string;
  readonly intake: {
    readonly purposeLabel: string;
    readonly opensCase: boolean;
    /** The purpose is screened (CPS, ROA); others go straight to the supervisor. */
    readonly screens: boolean;
    /** investigation | service (which kind of case screen-in opens); empty when none. */
    readonly caseKind: string;
  } & import('./intake-types').IntakePurposeExtras;
  /** Increment 85: the SDM screening tool (CPS), its saved answers and the groups the allegations open. */
  readonly sdm?: {
    formKey: string;
    answers: import('@ccwis/engine-forms').FormResponse | null;
    openGroups: string[];
    /** Increment 86: allegation sub-types by maltreatment type (the SDM items each type opens). */
    subtypes?: Record<string, { key: string; label: string }[]>;
    /** Increment 144: answers (item key or field=value) and the greyed criteria they tick. */
    derived?: Record<string, string[]>;
    /** Increment 173: facts from the record that tick derived criteria (an Active SEN child). */
    facts?: Record<string, boolean>;
  } | null;
  readonly recommendedDecision?: string | null;
  /** Details form the purpose records (information and referral), with saved answers. */
  readonly details: {
    formKey: string;
    answers: import('@ccwis/engine-forms').FormResponse | null;
  } | null;
  /** The submit checklist, from the report workflow's guards. */
  readonly submitChecks: readonly { key: string; label: string; met: boolean; detail: string }[];
  readonly availableActions: string[];
  readonly timers: TimerView[];
  readonly history: HistoryEntry[];
}
export interface ReportRow {
  readonly id: string;
  /** Increment 119 (CJAMS Intake Referrals "Submitted date & time"). */
  readonly submittedAt?: string | null;
  /** Increment 119: with investigationId, tells a closed-at-intake report from one that opened a case. */
  readonly serviceCaseId?: string | null;
  /** Increment 87 (CJAMS intake lists): purpose, head of household, prior reports, decision due. */
  readonly purpose?: string;
  readonly updatedAt?: string;
  readonly restricted?: boolean;
  readonly headOfHousehold?: string | null;
  readonly priorReports?: number;
  readonly decisionDueAt?: string | null;
  readonly reportNumber: string;
  readonly status: string;
  readonly receivedAt: string;
  readonly channel: string;
  readonly decision: string | null;
  readonly recommendedResponseHours: number | null;
  readonly screener: string;
  readonly investigationId: string | null;
  /** Increment 157 (CJAMS supervisor INTAKE SUMMARY): the narrative's first words. */
  readonly summary?: string;
  /** Increment 157 (CJAMS Intake Referrals supervisor filter): who a pending report was sent to. */
  readonly sentToId?: string | null;
  readonly sentTo?: string | null;
}
export interface CaseRow {
  readonly id: string;
  readonly caseNumber: string;
  readonly pathway: string;
  readonly caseLabel: string;
  readonly status: string;
  readonly disposition: string | null;
  readonly worker: string;
  readonly supervisor: string;
  readonly startedAt: string;
  readonly focus: string;
  readonly nextDue: { label: string; dueAt: string } | null;
  /** Increment 157 (CJAMS My IR / My AR Cases columns). */
  readonly purpose?: string | null;
  readonly reportNumber?: string | null;
  readonly headOfHousehold?: string | null;
  readonly intakeReceivedAt?: string | null;
  readonly acceptedAt?: string | null;
  readonly completedAt?: string | null;
  readonly jurisdiction?: string | null;
}
export interface RetentionState {
  readonly state: 'not-yet' | 'due' | 'held';
  readonly eligibleOn: string | null;
  readonly heldBy: { readonly id: string; readonly reportNumber: string } | null;
  /** Increment 161: a legal hold on the case's documents suspends expungement. */
  readonly legalHold?: boolean;
  /** Increment 172: the allegations whose maltreator's retention has ended; fewer than all is partial. */
  readonly dueAllegationIds?: readonly string[];
  readonly partial?: boolean;
  /** Increment 191 (APX-21): the date the record became due (the earliest due allegation's date). */
  readonly dueOn?: string;
  /** Increment 191: each alleged maltreator's own retention date (live allegations only). */
  readonly maltreators?: readonly {
    readonly personId: string | null;
    readonly retentionOn: string;
    readonly allegationIds: readonly string[];
    readonly due: boolean;
  }[];
}
export interface RetentionRow extends RetentionState {
  readonly id: string;
  readonly caseNumber: string;
  readonly disposition: string | null;
}

export interface CaseView {
  /** Increment 120 (CJAMS ASSIGNMENTS). */
  readonly assignments?: CaseAssignment[];
  /** Increment 125 (CJAMS Decision history). */
  readonly decisions?: import('./common-types').DecisionHistoryRow[];
  /** Increment 105 (CJAMS "Related cases"). */
  readonly relatedCases?: RelatedReport[];
  /** Increment 104: meetings, consult reviews and visitation logs. */
  readonly records?: CaseRecord[];
  /** Increment 103 (CJAMS SUMMARY tab). */
  readonly intakeSummary?: IntakeSummaryView;
  /** Increment 101: finding notices prepared after completion. */
  readonly notices?: {
    id: string;
    recipientType: string;
    recipientName: string;
    template: string;
    title: string;
    body: string;
    appealBy: string | null;
    preparedAt: string;
    sentOn: string | null;
    method: string | null;
  }[];
  /** Increment 100 (CJAMS overdue reason pop-up): due for the case worker, with the skips left. */
  readonly overduePrompt?: { due: boolean; skipsLeft: number } | null;
  readonly id: string;
  readonly version: number;
  readonly caseNumber: string;
  /** Configured name of the case type for its pathway, e.g. Investigation or Family assessment. */
  readonly caseLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly pathway: string;
  /** Record sections the case workflow uses; the page shows only these. */
  readonly sections: { readonly findings: boolean; readonly summary: boolean; readonly appeal: boolean };
  /** The case summary configured for the pathway (e.g. AR summary, closure checklist). */
  readonly summary: {
    formKey: string;
    label: string;
    answers: import('@ccwis/engine-forms').FormResponse | null;
  } | null;
  /** The case workflow's states in order, for the stage path. */
  readonly stages: readonly { key: string; label: string; terminal: boolean }[];
  readonly disposition: string | null;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly expungementEligibleOn: string | null;
  readonly expungementAction: string | null;
  /** Retention: not yet, due for expungement, or held by a later report about the same people. */
  readonly retention: RetentionState;
  readonly worker: { id: string; name: string };
  readonly supervisor: { id: string; name: string };
  readonly appealWorker: { id: string; name: string } | null;
  readonly report: { id: string; reportNumber: string; receivedAt: string; narrative: string | null };
  readonly participants: {
    personId: string;
    roles: string[];
    /** Increment 143 (CJAMS Person Role): in-household or other; null when not recorded. */
    personRole?: string | null;
    confirmedAt?: string | null;
    person: PersonSummary | null;
  }[];
  readonly relationships: {
    id: string;
    personAId: string;
    personBId: string;
    type: string;
    isCaregiver?: boolean;
    /** Increment 153: what A is to B and B to A ("Biological Child"). */
    aToB?: string;
    bToA?: string;
  }[];
  readonly allegations: (Allegation & {
    victimPersonId: string | null;
    maltreatorPersonId: string | null;
    finding: { finding: string; rationale: string; findingDate: string } | null;
    /** Increment 89 (CJAMS maltreatment allegation tab). */
    detail?: AllegationDetail | null;
  })[];
  /** Increment 90 (CJAMS findings): each finding's elements form and the explanations. */
  readonly findingForms?: {
    elements: Record<string, { formKey: string; answers: import('@ccwis/engine-forms').FormResponse | null }>;
    explanations: { formKey: string; answers: import('@ccwis/engine-forms').FormResponse | null };
    /** Increment 153: each allegation's own explanations and its panel's audit grid. */
    byAllegation?: Record<string, import('@ccwis/engine-forms').FormResponse>;
    audit?: Record<string, ChangeEntry[]>;
    /** Increment 153: the elements form each finding of each allegation opens ('' for none). */
    choices?: Record<string, Record<string, string>>;
  };
  /** Increment 153 (CJAMS Status/Disposition "Status *"). */
  readonly completionStatus?: string | null;
  readonly recommendation?: string | null;
  /** Increment 91 (CJAMS assessment templates): each template's form, category, due date and per-child flag. */
  /** Increment 201 (catalogue v4): the shared catalogue fields, with CPS due date and result rule. */
  readonly assessmentCatalogue?: (import('./casework-assessment-types').CatalogueFields & {
    category: string;
    /** Increment 154: null when the template has no due days. */
    dueOn: string | null;
    result: string;
  })[];

  /** Increment 205: the follow-up due items on the case (the form rail's linked follow-ups). */
  readonly assessmentFollowUps?: import('./casework-assessment-types').CaseFollowUp[];
  /** Increment 127: the contact purposes this case offers (investigation.contact-purposes). */
  readonly contactPurposes?: string[];
  /** Increment 150 (CJAMS notes grid): the notes with author, entry, pin and addenda. */
  readonly contactNotes?: ContactNote[];
  readonly contactSettings?: ContactNoteSettings;
  readonly contacts: {
    id: string;
    type: string;
    occurredAt: string;
    location: string | null;
    participantPersonIds: string[];
    childSeenAlone: boolean;
    narrative: string;
    /** Increment 89 (CJAMS contact notes). */
    endedAt?: string | null;
    purposes?: string[];
    locationCode?: string | null;
    direction?: string | null;
    completed?: boolean;
    subjectPersonIds?: string[];
    editable: boolean;
    addendumOf: string | null;
  }[];
  readonly assessments: ({
    id: string;
    type: string;
    childPersonId: string | null;
    result: string | null;
    status: string;
    createdAt: string;
    /** Increment 117: the submitted answers and their form, for the supervisor's review. */
    formKey?: string | null;
    answers?: import('@ccwis/engine-forms').FormResponse | null;
    /** Increment 201 (A-8, A-18). */
    copiedFrom?: string | null;
    documentIds?: string[];
  } & import('./cps-assessment-types').CpsAssessmentRecord)[];
  /** The service case an approved connection request opened for the same report (increment 8). */
  readonly connectedServiceCase: { id: string; caseNumber: string; status: string } | null;
  readonly requests: {
    id: string;
    kind: string;
    status: string;
    reasonCode: string | null;
    note: string;
    createdAt: string;
  }[];
  readonly appeal: {
    status: string;
    appellant: string;
    receivedOn: string;
    grounds: string;
    decision: string | null;
    decisionNote: string | null;
    expungementAction: string | null;
  } | null;
  /** Increment 172: the appeal, finalization and expungement of each allegation. */
  readonly appeals?: import('./appeal-types').CaseAppeals;
  readonly timers: (TimerView & { overdue: boolean })[];
  /** Video 1 f0144: when the first completed face-to-face contact took place (the met chip). */
  readonly responseMetAt?: string | null;
  readonly prerequisites: { key: string; label: string; met: boolean; detail: string; optional?: boolean }[];
  readonly availableActions: string[];
  readonly history: HistoryEntry[];
}
export interface CodeValue {
  readonly key: string;
  readonly label: string;
}

/** Increment 89: what the investigation recorded about an allegation (CJAMS maltreatment allegation). */
export interface AllegationDetail {
  /** Increment 132 (F4 phase 1): sent back as If-Match. */
  readonly version: number;
  readonly notApplicable?: boolean;
  readonly location?: string | null;
  readonly otherJurisdiction?: boolean;
  readonly incidentStart?: string | null;
  readonly incidentEnd?: string | null;
  readonly incidentTime?: string | null;
  readonly approximate?: boolean;
  /** Increment 153: CJAMS lists (code keys). */
  readonly injuryAreas?: readonly string[];
  readonly maltreatmentCharacteristics?: readonly string[];
  readonly injuryCharacteristics?: readonly string[];
  readonly injuryComment?: string | null;
  readonly characteristicsComment?: string | null;
  readonly providerInvolved?: boolean;
  readonly fatalityContributing?: boolean;
}

/** Increment 103 (CJAMS case SUMMARY tab): the intake a case came from. */
export interface IntakeSummaryView {
  reportId: string;
  reportNumber: string;
  receivedAt: string;
  channel: string;
  purpose: string;
  restricted: boolean;
  narrative: string | null;
  reporter: {
    name: string | null;
    role: string | null;
    organization: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    /** Video 1 f0081: the reporter's title and phone extension. */
    title?: string | null;
    phoneExt?: string | null;
  } | null;
  /** Video 1 f0081 "System Created Date". */
  createdAt?: string;
  /** Video 1 f0242: the intake's incident location (the allegation's default). */
  incidentLocation?: string | null;
  headOfHouseholdPersonId: string | null;
  dangerToWorker: boolean;
  /** Demo validation video 3 (C-190): a request for services' request types and in-home sub-types. */
  requestTypes?: string[];
  requestSubTypes?: string[];
  /** Increment 181 (CJAMS case Persons "Quick Person History", v1 f0082): the intake's cards. */
  quickPersons?: Pick<QuickPersonCard, 'id' | 'givenName' | 'familyName' | 'roles' | 'resolvedPersonId'>[];
}
type QuickPersonCard = NonNullable<ReportView['quickPersons']>[number];

/** Increment 104: a meeting, consult review or visitation log on a case. */
export interface CaseRecord {
  id: string;
  kind: string;
  formKey: string;
  answers: import('@ccwis/engine-forms').FormResponse;
  completedAt: string;
}

/** Increment 105, 120, 153 types split out (file size). */
export * from './case-record-types';
