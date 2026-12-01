import type { TimerView } from './common-types';

/** Title IV-E foster care determinations (increment 13). */
export interface IveRow {
  readonly id: string;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly type: string;
  /** 0 = initial; 1, 2, … = annual redeterminations. */
  readonly periodNo: number;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly status: string;
  readonly outcome: string | null;
  readonly child: {
    id: string;
    name: string;
    birthDate: string | null;
    /** Increment 188 (IVE-FC-5): Client ID and the name parts and county the search uses. */
    personNumber?: string;
    givenName?: string;
    familyName?: string;
    county?: string | null;
  } | null;
  readonly specialist: { id: string; name: string } | null;
  readonly createdAt: string;
  /** Increment 188 (IVE-FC-5; FD 11 img14): the dashboard columns. */
  readonly agency?: string;
  readonly jurisdiction?: string | null;
  readonly removedOn?: string | null;
  readonly removalAge?: { years: number; months: number } | null;
  readonly reviewPeriod?: { start: string | null; end: string | null };
  readonly assignmentStatus?: string;
}

/** Increment 188 (IVE-FC-4): the dashboard search fields. */
export interface IveSearch {
  readonly clientId: string;
  readonly first: string;
  readonly last: string;
  readonly removedOn: string;
  readonly status: string;
  readonly county: string;
}

/** Increment 188 (IVE-FC-33): one month of the first period and whether IV-E is claimed for it. */
export interface IveClaimMonth {
  readonly month: string;
  readonly claimable: boolean;
  readonly outcome: string;
  readonly reason: string;
}

/** Increment 188 (IVE-FC-65; FD 11 img20): one approval request on the IV-E Approvals tab. */
export interface IveApprovalRow {
  readonly id: string;
  readonly recordId: string;
  readonly link: 'determinations' | 'assistance';
  readonly child: { name: string; personNumber: string } | null;
  readonly requestedFrom: string;
  readonly requestedOn: string;
  readonly requestedTo: string;
  readonly approvalStatus: 'review' | 'approved' | 'rejected';
  readonly program: string;
  readonly periodNo: number;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
}

/** Increment 188 (IVE-FC-8): a removal of the child with its IV-E foster care periods. */
export interface FosterCareHistoryRow {
  readonly removalId: string;
  readonly episodeNo: number | null;
  readonly caseNumber: string;
  readonly removedOn: string;
  readonly exitOn: string | null;
  readonly manner: string;
  readonly determinations: readonly {
    id: string;
    periodNo: number;
    periodStart: string | null;
    periodEnd: string | null;
    status: string;
    outcome: string | null;
  }[];
}

/** Increment 188 (IVE-FC-10 Disposition): one approval request of the determination. */
export interface IveDispositionRow {
  readonly id: string;
  readonly title: string;
  readonly submittedBy: string;
  readonly submittedAt: string;
  readonly assignedTo: string | null;
  readonly status: string;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly note: string | null;
}

/** Increment 188 (IVE-FC-62): a worksheet laid out for printing or saving as PDF. */
export interface IveReport {
  readonly key: string;
  readonly title: string;
  readonly header: readonly { label: string; value: string }[];
  readonly sections: readonly {
    heading: string;
    rows?: readonly { label: string; value: string }[];
    table?: { columns: readonly string[]; rows: readonly (readonly string[])[] };
  }[];
}

export interface IveComponent {
  readonly key: string;
  readonly label: string;
  readonly result: 'pass' | 'fail' | 'missing';
  readonly reason: string;
  /** Increment 170: the rule messages of the component's criteria (FD 11 img35). */
  readonly messages?: readonly { criterion: string; label: string; result: string; reason: string }[];
}

/** Increment 170: one review period of the episode (FD 11 img38). */
export interface IvePeriod {
  readonly id: string;
  readonly periodNo: number;
  readonly period: string;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly status: string;
  readonly outcome: string | null;
  readonly determinedAt: string | null;
}

/** Increment 170: what the determination inherits from the case, court and person (FD 11 steps). */
export interface IveInherited {
  readonly legal: {
    removedOn: string;
    manner: string;
    safeHaven: boolean;
    exitOn: string | null;
    addressAfterRemoval: string | null;
    removedFrom: { personId: string; name: string; personNumber: string; relationship: string | null }[];
  };
  readonly orders: {
    orderedOn: string;
    type: string;
    contraryToWelfare: boolean | null;
    reasonableEffortsPrevent: boolean | null;
    reasonableEffortsPermanency: boolean | null;
    bestInterest: boolean | null;
    permanencyGoal: string | null;
    hearingOn?: string | null;
    judge?: string | null;
    nextHearingOn?: string | null;
  }[];
  readonly child: {
    name: string;
    personNumber: string;
    birthDate: string | null;
    age: number | null;
    usCitizen: string | null;
    safeHaven: boolean;
  };
  readonly placements: {
    /** Increment 183 (FD 11 img37): placement or living arrangement, provider id and address. */
    kind?: 'placement' | 'living';
    providerNumber?: string | null;
    providerAddress?: string | null;
    sameAsPlacement?: boolean;
    provider: string;
    setting: string;
    status: string;
    startOn: string;
    endOn: string | null;
    reimbursable: boolean;
  }[];
  readonly placementResult: string;
  /** Increment 188 (IVE-FC-73): in foster care for 12 months or more (from the placement). */
  readonly inCareTwelveMonths?: { answer: boolean; since: string; asOf: string };
  readonly people: Record<string, { key: string; label: string; address?: string | null }[]>;
}

export interface IveView extends IveRow {
  readonly version: number;
  readonly statusLabel: string;
  readonly removal: {
    removedAt: string;
    manner: string;
    status: string;
    currentPlacement: { providerId: string; setting: string; startAt: string } | null;
  };
  readonly orders: {
    orderedOn: string;
    type: string;
    hearingType: string;
    contraryToWelfare: boolean | null;
    reasonableEffortsPrevent: boolean | null;
    reasonableEffortsPermanency: boolean | null;
    bestInterest: boolean | null;
  }[];
  readonly worksheet: import('@ccwis/engine-forms').FormResponse | null;
  readonly components: IveComponent[];
  readonly ruleRefs: string[];
  readonly determinedAt: string | null;
  readonly narrative: string | null;
  readonly decisionNote: string | null;
  /** Increment 78 (Q13-2, Q15-2): facts the specialist records, and the settings that ask for them. */
  readonly vpaSignedOn: string | null;
  readonly extensionCondition: string | null;
  readonly voluntaryFrom: string;
  readonly extensionAge: number;
  readonly checks: { key: string; label: string; met: boolean; detail: string }[];
  readonly isSpecialist: boolean;
  readonly canAssign: boolean;
  readonly timers: (TimerView & { overdue: boolean })[];
  /** Increment 160: the removal home's household and its deemed income (trace for the approver). */
  readonly household?: Household | null;
  readonly deemedIncome?: DeemedIncome | null;
  /** Increment 170: CJAMS steps, review periods, signatures and the supervisor's review. */
  readonly formKey?: string;
  readonly inherited?: IveInherited;
  readonly periods?: IvePeriod[];
  readonly outcomeBasis?: { rule: string | null; citation: string } | null;
  /** Increment 188 (IVE-FC-33): the claimability of each month of the first period. */
  readonly claimMonths?: IveClaimMonth[] | null;
  readonly specialistSignature?: string | null;
  readonly specialistSignedOn?: string | null;
  readonly supervisorSignature?: string | null;
  readonly supervisorSignedOn?: string | null;
  readonly canReview?: boolean;
}

/** Increment 170: an income row of a household member (CJAMS Add Income). */
export interface HouseholdIncome {
  readonly source: string;
  readonly earned: boolean;
  readonly frequency: string;
  readonly amountCents: number;
  readonly startOn?: string | null;
  readonly endOn?: string | null;
  readonly verification?: string;
  readonly disregard?: string | null;
  readonly note?: string | null;
  /** Increment 183 (FD 11 img4): the server's entry stamp and the data source. */
  readonly enteredOn?: string | null;
  readonly enteredBy?: string | null;
  readonly dataSource?: string | null;
}
/** Increment 170: an asset of a household member (CJAMS Add Asset). */
export interface HouseholdAsset {
  readonly type: string;
  readonly verification: string;
  readonly startOn?: string | null;
  readonly endOn?: string | null;
  readonly marketValueCents: number;
  readonly faceValueCents?: number | null;
  readonly amountOwedCents?: number | null;
  readonly disregard?: string | null;
  readonly locationName?: string | null;
  readonly note?: string | null;
  /** Increment 183 (FD 11 img5). */
  readonly accountNumber?: string | null;
  readonly beneficiary?: string | null;
  readonly address1?: string | null;
  readonly address2?: string | null;
  readonly city?: string | null;
  readonly state?: string | null;
  readonly county?: string | null;
  readonly zip?: string | null;
  readonly enteredOn?: string | null;
  readonly enteredBy?: string | null;
}

/** Increment 160: the removal home's household for the deemed income calculation. */
export interface Household {
  readonly month: string;
  readonly receivedAfdcRecently?: boolean;
  readonly members: readonly {
    readonly key: string;
    readonly label: string;
    readonly role: string;
    readonly inUnit: boolean;
    readonly fullTimeStudent?: boolean;
    readonly incomes: readonly HouseholdIncome[];
    readonly dependentCare?: readonly { childAge: number; monthlyCostCents: number }[];
    readonly dependentsOutsideUnit?: number;
    readonly paidOutCents?: number;
    readonly personId?: string | null;
    readonly deemed?: boolean;
    readonly assets?: readonly HouseholdAsset[];
  }[];
}

/** Increment 160: the deemed income result with its explanation trace. */
export interface DeemedIncome {
  readonly month: string;
  readonly unitSize: number;
  readonly needStandardCents: number | null;
  readonly grossIncomeCents: number;
  readonly grossLimitCents: number | null;
  readonly grossTestMet: boolean | null;
  readonly deemedIncomeCents: number;
  readonly countableIncomeCents: number;
  readonly incomeTestMet: boolean | null;
  readonly members: readonly {
    key: string;
    label: string;
    treatment: string;
    grossEarnedCents: number;
    grossUnearnedCents: number;
    toUnitCents: number;
  }[];
  readonly trace: readonly {
    member: string | null;
    step: string;
    label: string;
    amountCents: number;
    ref: string;
  }[];
  readonly ruleRefs: readonly string[];
}
