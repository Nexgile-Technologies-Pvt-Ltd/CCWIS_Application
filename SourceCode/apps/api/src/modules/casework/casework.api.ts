import { eventName, ForbiddenError } from '@ccwis/contracts';
import type { Actor } from '@ccwis/engine-workflow';
import { canOversee, inScope, RESTRICTED_READ } from '../../common/access-scope.js';
import type { ActorContext, Tx } from '../../infrastructure/unit-of-work.js';
import type { OpenServiceCase } from '../intake/intake.api.js';
import type { GapStepSource } from './internal/gap-step-ports.js';

/** Public contract of the `casework` module: ongoing service cases and their service plans. */
export const SERVICE_CASE_RECORD = 'casework.service-case';
export const SERVICE_PLAN_RECORD = 'casework.service-plan';
export const REMOVAL_RECORD = 'casework.removal';

export const REMOVAL_WORKFLOW = 'casework.removal-episode';
export const PLACEMENT_WORKFLOW = 'casework.placement';
/** Decision table: whether a placement setting is kin and needs a least-restrictive justification. */
export const PLACEMENT_SETTING_TABLE = 'casework.placement-setting';

/** Decision table naming the workflow, programme and forms of a service case type. */
export const CASE_CONFIG_TABLE = 'casework.case-config';
export const CASEWORK_TIMERS_TABLE = 'casework.timer-durations';

export const CASEWORK_EVENTS = {
  opened: eventName('casework', 'ServiceCase', 'Opened'),
  assigned: eventName('casework', 'ServiceCase', 'Assigned'),
  closureRequested: eventName('casework', 'ServiceCase', 'ClosureRequested'),
  closed: eventName('casework', 'ServiceCase', 'Closed'),
  reopened: eventName('casework', 'ServiceCase', 'Reopened'),
  cancelled: eventName('casework', 'ServiceCase', 'Cancelled'),
  planSubmitted: eventName('casework', 'ServicePlan', 'Submitted'),
  planApproved: eventName('casework', 'ServicePlan', 'Approved'),
  childRemoved: eventName('casework', 'RemovalEpisode', 'Approved'),
  childPlaced: eventName('casework', 'Placement', 'Approved'),
  exitedCare: eventName('casework', 'RemovalEpisode', 'Ended'),
  /** A batch of youth credit checks for the bureau integration (increment 51). */
  creditCheckBatchSubmitted: eventName('casework', 'CreditCheckBatch', 'Submitted'),
} as const;

/** A closure or plan prerequisite, evaluated live and enforced as a workflow guard. */
export interface CaseworkCheck {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
  /** Increment 176: shown, but the step goes ahead without it (an agency setting). */
  readonly advisory?: boolean;
}

/** A service case as other modules see it. */
export interface ServiceCaseRef {
  readonly id: string;
  readonly caseNumber: string;
  readonly status: string;
}

/** One of the family's open service cases a CPS case may connect to (B1 "Re-use" grid). */
export interface ConnectableCase extends ServiceCaseRef {
  readonly county: string | null;
  /** The day the case opened (yyyy-mm-dd), and the day it closed when it has. */
  readonly startOn: string;
  readonly endOn: string | null;
}

/**
 * Service cases for other modules: an approved investigation request opens a connected service
 * case for the same report (increment 8, flow 1); the investigation shows the link.
 */
export interface ServiceCases {
  open(tx: Tx, input: OpenServiceCase): Promise<{ id: string; caseNumber: string }>;
  /**
   * A case opened without an intake report (increment 62): the courtesy-supervision case for a child
   * another state placed here under ICPC.
   */
  openWithoutReport(
    tx: Tx,
    input: Omit<OpenServiceCase, 'reportId'>,
  ): Promise<{ id: string; caseNumber: string }>;
  /**
   * Closes a case with the record it serves (increment 74): the courtesy-supervision case with its
   * incoming ICPC request. False when the case was already closed.
   */
  closeWith(tx: Tx, caseId: string, note: string, actor: Actor): Promise<boolean>;
  /** The latest service case opened for the report and not cancelled; null when none. */
  forReport(tx: Tx, reportId: string): Promise<ServiceCaseRef | null>;
  /** Who works the case and who is in it, for modules that record on a case (court). */
  context(tx: Tx, caseId: string): Promise<ServiceCaseContext>;
  /**
   * Increment 139: the read facts of many cases in one query, for agency lists (no N+1). Unknown
   * ids are left out of the map.
   */
  readFacts(tx: Tx, caseIds: readonly string[]): Promise<Map<string, CaseReadFacts>>;
  /** Increment 139: the cases the person is a member of (sealed memberships too), for child-keyed reads. */
  casesOfPerson(tx: Tx, personId: string): Promise<string[]>;
  /** Increment 178 (Case Connect, FD 16 ¶2-3): the family's open cases, and connecting one to a report. */
  connectable?(tx: Tx, personIds: readonly string[]): Promise<ConnectableCase[]>;
  connect?(
    tx: Tx,
    caseId: string,
    reportId: string,
    participants: readonly { personId: string; roles: readonly string[] }[],
  ): Promise<{ id: string; caseNumber: string }>;
  /** A removal episode with its current approved placement. */
  removalFacts(tx: Tx, removalId: string): Promise<RemovalFacts>;
  /** Increment 171: the child's adoption, guardianship and latest placement on the case (IV-E assistance). */
  assistanceFacts(tx: Tx, caseId: string, childPersonId: string): Promise<AssistanceFacts>;
  /** Increment 177: the removal episodes of a case, for the court order's Removal Episode. */
  removalsOfCase?(
    tx: Tx,
    caseId: string,
  ): Promise<{ id: string; childPersonId: string; episodeNo: number; removedAt: Date; status: string }[]>;
  /** Approved (current or ended) placements overlapping [from, to), for monthly payment validation. */
  placementsOverlapping(tx: Tx, from: Date, to: Date): Promise<PlacementFact[]>;
  placement(tx: Tx, placementId: string): Promise<PlacementFact>;
  /** Actions of the latest service plan version of the case (purchase authorizations; increment 45). */
  planActions(tx: Tx, caseId: string): Promise<{ id: string; text: string }[]>;
  /**
   * Increment 186 (FIN-PA-1, MAP Case Module r51-52): the case's service log entries (Service ID).
   * Demo validation of video 15 (OOH-42): with the clients and the vendor's provider, so a purchase
   * authorization opened from the log carries its client and vendor.
   */
  serviceLogs(
    tx: Tx,
    caseId: string,
  ): Promise<
    {
      id: string;
      service: string;
      provider: string | null;
      plannedStart: string;
      personIds: readonly string[];
      providerId: string | null;
    }[]
  >;
  /** Cases a QA review cycle samples from (increment 52); sealed and cancelled cases never are. */
  casesForSampling(tx: Tx, criteria: SamplingCriteria): Promise<SamplingCase[]>;
  /**
   * Read access to cases for a purpose outside their assignment (increment 63): users holding the
   * capability may read them until the grants are revoked, e.g. a QA cycle's sampled cases.
   */
  grantRead(
    tx: Tx,
    grant: { caseIds: readonly string[]; purpose: string; referenceId: string; capability: string },
  ): Promise<void>;
  /**
   * Whether the user reads the case through an open access grant (increment 75, Q63-2): a QA
   * reviewer on a case sampled by an open cycle reads the other tabs their permissions open (court,
   * ICWA, finance). Never a write path.
   */
  hasReadGrant(tx: Tx, caseId: string, capabilities: readonly string[]): Promise<boolean>;
  /**
   * Increment 152 (Q8-6, as the case page and its documents): whether the user works a still-open
   * investigation of the case's report, so the CPS case's Court tab reads the connected service
   * case. Never a write path.
   */
  isInvestigationReader(tx: Tx, caseId: string, userId: string): Promise<boolean>;
  /** The case's county under `casework.case-county` (increment 75, Q63-1); null when unknown. */
  county(tx: Tx, caseId: string): Promise<string | null>;
  /** Revokes every open grant of the reference (the QA cycle closed). */
  revokeReads(tx: Tx, referenceId: string): Promise<void>;
}

export interface SamplingCriteria {
  /** Case types to include; empty for all. */
  readonly caseTypes: readonly string[];
  /** Increment 163: `closed` — closed cases (closed within the period, when one is given). */
  readonly status: 'open' | 'any' | 'closed';
  /** Opened on or after / before (YYYY-MM-DD), when given. */
  readonly openedFrom?: string | undefined;
  readonly openedTo?: string | undefined;
  /** Increment 163: program areas to include (empty or missing for all). */
  readonly programAreas?: readonly string[] | undefined;
  /** Increment 163: the cases of these org units (teams) only (empty or missing for all). */
  readonly orgUnitIds?: readonly string[] | undefined;
  /** Increment 163: the period under review (YYYY-MM-DD): the case was open at some time in it. */
  readonly periodFrom?: string | undefined;
  readonly periodTo?: string | undefined;
}
export interface SamplingCase {
  readonly id: string;
  readonly caseNumber: string;
  readonly caseType: string;
  readonly status: string;
  /** Increment 63: for stratified samples. */
  readonly programArea: string;
  /** Increment 163: the case's team. */
  readonly orgUnitId: string | null;
}

export interface PlacementFact {
  readonly placementId: string;
  readonly removalId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly providerId: string;
  readonly setting: string;
  /** approved (current) | ended | submitted | returned (increment 47). */
  readonly status: string;
  readonly startAt: Date;
  readonly endAt: Date | null;
}

export interface ServiceCaseContext extends ServiceCaseRef {
  readonly familyWorkerId: string | null;
  readonly supervisorId: string;
  readonly members: readonly { personId: string; roles: readonly string[] }[];
  /** Increment 135 (F2 part 2): the case's unit, for data scope; null when it has none. */
  readonly orgUnitId: string | null;
  /** Sealed after an adoption broke the link (Q29-2): closed without `casework.sealed.read`. */
  readonly sealed: boolean;
  /** Opened from a restricted intake report (increment 134, F2-b). */
  readonly restricted: boolean;
}

/** Reads sealed cases and members (Q29-2; increment 29). */
export const CASE_SEALED_READ = 'casework.sealed.read';
/** Staff who approve or assign service cases see the cases in their data scope (increment 134). */
export const CASE_OVERSIGHT: readonly string[] = ['casework.case.approve', 'casework.case.assign'];

type ReadFacts = Pick<
  ServiceCaseContext,
  'familyWorkerId' | 'supervisorId' | 'orgUnitId' | 'sealed' | 'restricted'
>;
/** What the read rule needs of a case, with its number for list rows (increment 139). */
export type CaseReadFacts = ReadFacts & Pick<ServiceCaseContext, 'id' | 'caseNumber'>;
export type CaseReader = Pick<ActorContext, 'userId' | 'access'>;
export interface CaseReadOptions {
  /** The module's own oversight permissions, each limited to its data scope. */
  readonly oversight?: readonly string[] | undefined;
  /** The user reads the case through an open access grant (QA; `ServiceCases.hasReadGrant`). */
  readonly granted?: boolean | undefined;
  /**
   * Increment 152 (Q8-6): the user works a still-open investigation of the case's report
   * (`ServiceCases.isInvestigationReader`); reads as the family worker does, sealed cases excepted.
   */
  readonly investigator?: boolean | undefined;
}

/** Why the actor may not read the case, or null when they may (increment 135, F2 part 2). */
function readRefusal(
  ctx: ReadFacts,
  actor: CaseReader,
  caps: readonly string[],
  opts: CaseReadOptions,
): string | null {
  if (ctx.sealed && !caps.includes(CASE_SEALED_READ)) return 'This case is sealed.';
  if ([ctx.familyWorkerId, ctx.supervisorId].includes(actor.userId)) return null;
  if (opts.investigator) return null;
  if (ctx.restricted && !caps.includes(RESTRICTED_READ)) return 'This case is restricted.';
  if (canOversee(actor, caps, [...CASE_OVERSIGHT, ...(opts.oversight ?? [])], ctx.orgUnitId)) return null;
  if (opts.granted) return null;
  return 'This case is not assigned to you.';
}

/**
 * One read rule for every module that shows a service case's records (court, e-signature, finance,
 * ICPC; increment 135): a sealed case needs `casework.sealed.read`; the family worker and the
 * supervisor read; a restricted case is then closed without `case.restricted.read`; then oversight
 * within the data scope (casework approve/assign plus the module's own keys); then an open QA grant.
 */
export function canReadCase(
  ctx: ReadFacts,
  actor: CaseReader,
  caps: readonly string[],
  opts: CaseReadOptions = {},
): boolean {
  return readRefusal(ctx, actor, caps, opts) === null;
}

/** As `canReadCase`, throwing a `ForbiddenError` with the reason. */
export function assertCanReadCase(
  ctx: ReadFacts,
  actor: CaseReader,
  caps: readonly string[],
  opts: CaseReadOptions = {},
): void {
  const refusal = readRefusal(ctx, actor, caps, opts);
  if (refusal) throw new ForbiddenError(refusal);
}

/**
 * Increment 139: whether a row of an agency-wide list tied to the case is shown. The list's own
 * permission already let the user in, so after the sealed / assigned / restricted checks of the
 * read rule, the case's unit must be in the scope of one of `listPermissions` (keys the user holds;
 * agency scope shows every unit).
 */
export function canListCase(
  ctx: ReadFacts,
  actor: CaseReader,
  caps: readonly string[],
  listPermissions: readonly string[],
): boolean {
  if (ctx.sealed && !caps.includes(CASE_SEALED_READ)) return false;
  if ([ctx.familyWorkerId, ctx.supervisorId].includes(actor.userId)) return true;
  if (ctx.restricted && !caps.includes(RESTRICTED_READ)) return false;
  return listPermissions.some((k) => inScope(actor.access, k, ctx.orgUnitId));
}

/**
 * The cases of `caseIds` whose list rows the user sees (`canListCase`), from one batch read. Rows
 * not tied to a case (null) are not this function's concern: callers keep them.
 */
export async function listableCases(
  cases: Pick<ServiceCases, 'readFacts'>,
  tx: Tx,
  caps: readonly string[],
  listPermissions: readonly string[],
  caseIds: Iterable<string | null | undefined>,
): Promise<Map<string, CaseReadFacts>> {
  const ids = [...new Set([...caseIds].filter((id): id is string => !!id))];
  const facts = ids.length ? await cases.readFacts(tx, ids) : new Map<string, CaseReadFacts>();
  const out = new Map<string, CaseReadFacts>();
  for (const [id, f] of facts) if (canListCase(f, tx.actor, caps, listPermissions)) out.set(id, f);
  return out;
}

/** Nobody records on a sealed case (increment 135). */
export function assertNotSealedCase(ctx: Pick<ServiceCaseContext, 'sealed'>): void {
  if (ctx.sealed) throw new ForbiddenError('This case is sealed.');
}
export const SERVICE_CASES = Symbol('SERVICE_CASES');

export * from './internal/casework-ports.js';
/** Increment 233: the out-of-home requirements fact-source port (OOH_FACT_SOURCES). */
export * from './internal/ooh-fact-port.js';

/** Permission that lets a supervisor or director approve a removal outside office hours (Q8-5). */
export const AFTER_HOURS_REMOVAL_APPROVAL = 'casework.removal.approve-after-hours';
export const REMOVAL_PREREQUISITES_TABLE = 'casework.removal-prerequisites';
export const OFFICE_HOURS_TABLE = 'casework.office-hours';
export const LIVING_ARRANGEMENT_TABLE = 'casework.living-arrangement';

export const PERMANENCY_RECORD = 'casework.permanency-plan';
export const PERMANENCY_WORKFLOW = 'casework.permanency-plan';
/** Decision table: order of preference, minimum age and justification per permanency goal. */
export const PERMANENCY_GOAL_TABLE = 'casework.permanency-goal';
/**
 * Increment 189 (ADP-6): the key of a child's adoption matching review timer on the service case;
 * court starts it when an order changes the plan to adoption, casework satisfies it.
 */
export const adoptionMatchingTimerKey = (childPersonId: string) =>
  `adoption-matching-review:${childPersonId}`;

/** What other modules need to know about a removal episode (increment 13: Title IV-E). */
export interface RemovalFacts {
  readonly removalId: string;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly supervisorId: string;
  readonly childPersonId: string;
  readonly removedAt: Date;
  readonly manner: string;
  readonly status: string;
  readonly currentPlacement: { providerId: string; setting: string; startAt: Date } | null;
  /** Increment 170: the approved exit from care (null while in care). */
  readonly exitAt: Date | null;
  /** Increment 170: approved and ended placements of the episode, oldest first (IV-E placement step). */
  readonly placements: readonly {
    providerId: string;
    setting: string;
    status: string;
    startAt: Date;
    endAt: Date | null;
  }[];
  /** Increment 183 (FD 11 img37): the episode's living arrangements, oldest first. */
  readonly livingArrangements?: readonly {
    type: string;
    startAt: Date;
    endAt: Date | null;
    address: string | null;
  }[];
}

/** Increment 171: the facts IV-E adoption and guardianship assistance inherit from the case. */
export interface AssistanceFacts {
  readonly adoption: {
    id: string;
    status: string;
    finalisedOn: string | null;
    breakCourtOrderOn: string | null;
    adoptiveProviderId: string | null;
  } | null;
  readonly guardianship: {
    id: string;
    status: string;
    applicationOn: string | null;
    finalisedOn: string | null;
    guardianProviderId: string | null;
    /** Increment 279: the secondary guardian's own provider (null: the primary's household only). */
    secondaryProviderId?: string | null;
  } | null;
  readonly latestPlacement: { startAt: Date; providerId: string } | null;
  /**
   * Increment 275 (Q10): the child's last approved or ended placement on the case, with its setting,
   * for the subsidy rate cap (the board rate of the last foster care placement).
   */
  readonly lastPlacement?: { setting: string; startAt: Date; endAt: Date | null } | null;
}

/** Told when a supervisor approves a removal; eligibility opens the IV-E determination (FD 11). */
export interface RemovalListener {
  removalApproved(tx: Tx, facts: RemovalFacts): Promise<void>;
  /**
   * Increment 188 (IVE-FC-1): a placement of the removal was approved (the removal is in care); the
   * facts list it among `placements`. Eligibility opens the IV-E episode once removed and placed.
   */
  placementApproved?(tx: Tx, facts: RemovalFacts): Promise<void>;
  /** The child's exit from care was approved; the episode is over (increment 15). */
  removalEnded?(tx: Tx, facts: RemovalFacts): Promise<void>;
}
/** The facts of an approved break the link (increment 29); listeners move what follows the child. */
export interface LinkBrokenFacts {
  readonly fromCaseId: string;
  readonly fromChildPersonId: string;
  readonly toCaseId: string;
  readonly toChildPersonId: string;
}
/** Told when the link is broken: finance moves the adoption subsidy agreement (increments 29, 272). */
export interface AdoptionLinkListener {
  linkBroken(tx: Tx, facts: LinkBrokenFacts): Promise<void>;
}
export interface RemovalListenerBinding {
  addRemovalListener(listener: RemovalListener): void;
  addAdoptionLinkListener(listener: AdoptionLinkListener): void;
  /** Increment 176: the assistance dates that guard placements (S-GAP r94, r116). */
  addPlacementDateSource?(source: PlacementDateSource): void;
  /**
   * Increment 272 (ADR-014; IVE-AA-16): the children's guardianship and adoption subsidy agreements
   * over the registered sources, for the IV-E assistance worksheets.
   */
  subsidyAgreements?(tx: Tx, childPersonIds: readonly string[]): Promise<SubsidyAgreementFact[]>;
  /** Increment 275: a guardianship planning step whose record another module owns (the subsidy rate). */
  addGapStepSource?(source: GapStepSource): void;
  /** Increment 281 (ADP2-30, ADP3-12): eligibility's applicable child assessment status. */
  addAcaStatusSource?(source: import('./internal/casework-ports.js').AcaStatusSource): void;
}
/**
 * Increment 272 (ADR-014): a child's guardianship or adoption subsidy agreement as other modules see
 * it (finance owns the record). Signer one and two are the guardians or adoptive parents; the
 * director signs for the agency.
 */
export interface SubsidyAgreementFact {
  readonly id: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: 'guardianship' | 'adoption';
  /** Code value (`subsidy-agreement-type`). */
  readonly agreementType: string | null;
  /** incomplete | review | approved | denied | ended */
  readonly status: string;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly singleParent: boolean;
  readonly signer1SignedOn: string | null;
  readonly signer2SignedOn: string | null;
  readonly directorSignedOn: string | null;
}
/** Increments 176 and 272: finance's guardianship or adoption subsidy dates for a child. */
export interface PlacementDateSource {
  placementDates(
    tx: Tx,
    childPersonId: string,
  ): Promise<{
    /** The start of the child's latest agreement sent or in effect (placement exit guard, S-GAP r94). */
    agreementStartOn: string | null;
    /** Increment 189 (ADP-29): the date the child's adoption subsidy agreement was signed. */
    agreementSignedOn?: string | null;
  }>;
  /**
   * Increment 272 (GAP4-4, GAP4-42; Q11): the agreement in effect that a placement starting on this
   * day would overlap (no approved suspension covers the day), or null.
   */
  placementOverlap?(
    tx: Tx,
    childPersonId: string,
    startOn: string,
  ): Promise<{ agreementId: string; program: 'guardianship' | 'adoption' } | null>;
  /** Increment 272 (IVE-AA-16): the children's agreements (any status), newest first. */
  subsidyAgreements?(tx: Tx, childPersonIds: readonly string[]): Promise<SubsidyAgreementFact[]>;
}
export const REMOVAL_LISTENER_BINDING = Symbol('REMOVAL_LISTENER_BINDING');
/** Increment 275: the guardianship planning steps another module owns (the subsidy rate). */
export * from './internal/gap-step-ports.js';
/** Increment 282: the adoption subsidy stop (finance) and the birth record of a moved agreement. */
export * from './internal/adoption-subsidy-ports.js';
/** Increment 276: guardianship activation, called by finance inside the rate approval. */
export * from './internal/guardianship-activation-port.js';

/** A removal episode with its history, for the AFCARS out-of-home care file (increment 31). */
export interface AfcarsEpisode {
  readonly removalId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly removedAt: Date;
  /** When the removal was entered: the removal transaction date (45 CFR 1355.44(d)(2)). */
  readonly recordedAt: Date;
  readonly reasons: readonly string[];
  /** Set only once the exit is approved (the episode has ended). */
  readonly exitAt: Date | null;
  readonly exitRecordedAt: Date | null;
  readonly exitReason: string | null;
  readonly placements: readonly {
    setting: string;
    providerId: string;
    startAt: Date;
    endAt: Date | null;
    location: string | null;
    jurisdiction: string | null;
  }[];
  /** AFCARS removal and exit facts (increment 34). */
  readonly environmentAtRemoval: string | null;
  readonly traffickingBefore: string | null;
  readonly traffickingBeforeReportedOn: string | null;
  readonly traffickingInCare: string | null;
  readonly traffickingInCareReportDates: readonly string[];
  readonly exitTransferAgency: string | null;
  readonly livingArrangements: readonly { type: string; startAt: Date; endAt: Date | null }[];
}
export interface AfcarsPermanencyPlan {
  readonly childPersonId: string;
  readonly primaryGoal: string;
  readonly goalSetOn: string;
}
/** Read model for federal reporting; the reporting module never queries casework tables. */
export interface CaseworkAfcarsSource {
  /** Approved episodes that overlap [from, to), with approved placements and living arrangements. */
  episodesOverlapping(tx: Tx, from: Date, to: Date): Promise<AfcarsEpisode[]>;
  /** Reportable removals with a reason outside the current codes (increment 66, Q55-1). */
  removalsWithReasonsOutside(
    tx: Tx,
    current: readonly string[],
  ): Promise<
    {
      removalId: string;
      caseId: string;
      childPersonId: string;
      removedAt: Date;
      status: string;
      reasons: readonly string[];
    }[]
  >;
  /** Approved, superseded and ended permanency plans of the children, oldest first. */
  permanencyPlans(tx: Tx, childPersonIds: readonly string[]): Promise<AfcarsPermanencyPlan[]>;
  /** Adoptions of the children with the AFCARS family facts (1355.44(h); increment 38). */
  adoptions(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<
    {
      childPersonId: string;
      status: string;
      maritalStatus: string | null;
      relationship: readonly string[];
      jurisdiction: string | null;
      newPersonId: string | null;
      /** The adoptive family's home (provider), for (h)(3)–(h)(12) (increment 56). */
      providerId: string | null;
    }[]
  >;
  /** Finalised guardianships of the children with the AFCARS family facts (increment 43). */
  guardianships(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<
    {
      childPersonId: string;
      status: string;
      maritalStatus: string | null;
      relationship: readonly string[];
      jurisdiction: string | null;
      /** The guardian's home (provider), for (h)(3)–(h)(12) (increment 56). */
      providerId: string | null;
    }[]
  >;
  /** Dates of administrative reviews of the children's permanency plans (1355.44(f)(3); increment 33). */
  reviewDates(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<{ childPersonId: string; reviewedOn: string }[]>;
  /** Contacts with each child: type, when, and whether in the child's residence (1355.44(f)(5)–(f)(6)). */
  contacts(
    tx: Tx,
    childPersonIds: readonly string[],
  ): Promise<{ childPersonId: string; type: string; occurredAt: Date; inResidence: boolean }[]>;
}
export const CASEWORK_AFCARS_SOURCE = Symbol('CASEWORK_AFCARS_SOURCE');

/**
 * CCWIS Field mobile app (technical documentation §5.1, §6.3, C4): service cases for the briefcase
 * and contact notes from the device, implementing FieldCaseSource (common/field-work.ts).
 */
export const CASEWORK_FIELD = Symbol('CASEWORK_FIELD');
