/** The court record of a service case (increment 11). */
export interface CourtOrderView {
  readonly id: string;
  readonly orderedOn: string;
  readonly type: string;
  readonly contraryToWelfare: boolean | null;
  readonly reasonableEffortsPrevent: boolean | null;
  readonly reasonableEffortsPermanency: boolean | null;
  readonly bestInterest: boolean | null;
  readonly permanencyGoal: string | null;
  readonly qrtpDecision: string | null;
  readonly noEffortsAcknowledged: boolean;
  readonly note: string | null;
  /** Increment 177 (CJAMS Court Order). */
  readonly outcomes?: string[];
  readonly removalId?: string | null;
  readonly details?: OrderDetails;
}

/** Increment 177: the CJAMS court order parts (MAP r671-712). */
export interface OrderDetails {
  language?: Record<string, { details?: string }>;
  delayRemovalDays?: number;
  checklist?: Record<string, { details?: string }>;
  hcdm?: {
    role?: string;
    authorized?: boolean;
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
  };
}

/** Increment 177: the CJAMS hearing details (MAP r651-670). */
export interface HearingDetails {
  hearingTypes?: string[];
  courtCaseNumbers?: { personId: string; number: string }[];
  annualNoticeOn?: string;
  noticeSentOn?: string;
  changeOfPermanency?: boolean;
  changeOfPermanencyFtdm?: boolean;
  magistrate?: string;
  state?: string;
  county?: string;
  noFurtherInvolvement?: boolean;
  exceptionAppealFiled?: boolean;
  /** Increment 241 (spec part B §B2): "No further involvement with court" per client. */
  noFurtherInvolvementPersonIds?: string[];
}

export interface HearingView {
  readonly id: string;
  readonly type: string;
  readonly status: 'scheduled' | 'held' | 'continued' | 'cancelled';
  readonly scheduledAt: string;
  readonly heldAt: string | null;
  readonly judge: string | null;
  readonly continuanceReason: string | null;
  readonly note: string | null;
  readonly order: CourtOrderView | null;
  /** Increment 287: locked by a TPR order on the petition (a hearing scheduled after it is not). */
  readonly locked?: boolean;
  readonly details?: HearingDetails;
  /** Increment 241 (OOH-12): the court case number it is heard under, and the version. */
  readonly courtCaseId?: string | null;
  readonly version?: number;
}

export interface PetitionView {
  readonly id: string;
  readonly childPersonId: string;
  readonly childName: string;
  readonly type: string;
  readonly filedOn: string;
  readonly court: string;
  readonly docketNumber: string | null;
  readonly status: string;
  readonly note: string | null;
  readonly locked: boolean;
  readonly hearings: HearingView[];
  /** Increment 189 (ADP-9). */
  readonly otherClients?: { id: string; name: string }[];
  readonly details?: { childAttorney?: string; ldssAttorney?: string; witness?: string; groupId?: string };
  /** Increment 241 (OOH-11): sent as If-Match to enter the Court Petition ID. */
  readonly version?: number;
}

/** Increment 241 (OOH-12): a court case number of a client on the case. */
export interface CourtCaseView {
  readonly id: string;
  readonly clientPersonId: string;
  readonly clientName: string;
  readonly courtCaseNumber: string;
  readonly startOn: string;
  readonly endOn: string | null;
  readonly version?: number;
}

/** Increment 241 (OOH-12): a Hearing Details banner (decision table court.hearing-alerts). */
export interface HearingAlertView {
  readonly message: string;
  readonly tone: string;
  readonly hearingIds: readonly string[];
}

/** A legal custody period on the case (increment 11; CJAMS fields 177; grid and edit 227). */
export interface CustodyView {
  readonly id: string;
  /** Increment 227: the service case number, the grid's Case ID. */
  readonly caseNumber?: string;
  readonly childPersonId?: string;
  readonly childName: string;
  readonly custodian: string;
  readonly custodianName: string | null;
  readonly fromOn: string;
  readonly toOn: string | null;
  /** Increment 177: the CJAMS legal custody fields. */
  readonly custodianPersonId?: string | null;
  /** Increment 227: the name of the custodian chosen from the case. */
  readonly custodianPersonName?: string | null;
  readonly details?: {
    relationship?: string;
    address?: string;
    homePhone?: string;
    workPhone?: string;
    ext?: string;
    reason?: string;
  };
  /** Increment 227: sent as If-Match to edit or delete. */
  readonly version?: number;
  /** Increment 267 (D12): the other live custody records of the child this one overlaps. */
  readonly overlaps?: readonly string[];
}

/** Increment 267 (D12): who holds a custody value (decision table court.custodian-holder). */
export interface CustodyHolder {
  readonly holder: 'agency' | 'other-agency' | 'person' | 'none';
  readonly nameRequired: boolean;
}

/** Increment 267 (D12): a child's custody on another case of the agency that overlaps this case's. */
export interface CustodyElsewhere {
  readonly childPersonId: string;
  readonly childName: string;
  readonly custodian: string;
  readonly fromOn: string;
  readonly toOn: string | null;
}

/** Increment 267 (ADP1-24): what the TPR detail opens with after a TPR order is saved. */
export interface TprPrefill {
  readonly orderId: string;
  readonly childPersonId: string;
  readonly decision: 'granted' | 'denied' | null;
  readonly contested: 'yes' | 'no' | null;
  readonly petitionOn: string;
  readonly decisionOn: string;
  readonly parents: readonly { parentPersonId: string; recorded: boolean }[];
}

/** Increment 227 (OOH-D-12): a person on the case, as the custody form pre-fills them. */
export interface CustodianPrefill {
  readonly personId: string;
  readonly address: string | null;
  readonly homePhone: string | null;
  readonly workPhone: string | null;
  readonly relationships: readonly { childPersonId: string; label: string }[];
}

export interface CourtView {
  readonly caseId: string;
  readonly canRecord: boolean;
  readonly children: { id: string; name: string }[];
  readonly parents: { id: string; name: string }[];
  /** Increment 189 (ADP-9): everyone on the case, for Other Clients. */
  readonly members?: { id: string; name: string }[];
  readonly petitions: PetitionView[];
  readonly custody: CustodyView[];
  /** Increment 227 (OOH-D-12): what the custody form pre-fills from the chosen person. */
  readonly custodianPrefill?: CustodianPrefill[];
  /** Increment 267 (D12): who holds each custody value; the child's custody on other cases. */
  readonly custodyHolders?: Record<string, CustodyHolder>;
  readonly custodyElsewhere?: CustodyElsewhere[];
  /** Increment 241 (OOH-11, OOH-12): court case numbers, banners and the petition help text. */
  readonly courtCases?: CourtCaseView[];
  readonly hearingAlerts?: HearingAlertView[];
  readonly petitionHelp?: string | null;
  /** Increment 177: the child's removal episodes, for the court order's Removal Episode. */
  readonly removals?: { id: string; childPersonId: string; label: string }[];
  readonly parentalRights: {
    id: string;
    /** Increment 189 (ADP-12). */
    childPersonId?: string;
    parentPersonId?: string;
    childName: string;
    parentName: string;
    status: string;
    effectiveOn: string;
    appealed: boolean;
    /** Increment 177: the CJAMS TPR details. */
    version?: number;
    decision?: 'granted' | 'denied' | null;
    details?: RightsDetails;
  }[];
}

/** Increment 177: the CJAMS Termination of Parental Rights details (MAP r304-319). */
export interface RightsDetails {
  servedOn?: string;
  methodOfService?: string;
  contested?: 'yes' | 'no';
  petitionOn?: string;
  decisionOn?: string;
  relationship?: string;
  termination?: string;
  appealed?: boolean;
  appealedBy?: 'agency' | 'client';
  appealOn?: string;
  appealDecision?: string;
  appealDecisionOn?: string;
  reason?: string;
}
