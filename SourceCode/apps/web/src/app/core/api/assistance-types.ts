import type { FormResponse } from '@ccwis/engine-forms';
import type { IveComponent } from './eligibility-types';

/** Increment 171: a IV-E adoption or guardianship assistance determination (FD 12, FD 13). */
export interface AssistanceRow {
  readonly id: string;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly program: 'adoption' | 'guardianship';
  /** aca | initial | redetermination */
  readonly kind: string;
  readonly periodNo: number;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly status: string;
  readonly outcome: string | null;
  readonly child: {
    id: string;
    name: string;
    personNumber: string;
    birthDate: string | null;
    givenName: string;
    familyName: string;
    county: string | null;
  } | null;
  readonly specialist: { id: string; name: string } | null;
  readonly createdAt: string;
  /** Increment 183 (FD 12 img5): the dashboard's Agency, Jurisdiction and Subsidy Start Date. */
  readonly agency: string;
  readonly jurisdiction: string | null;
  readonly subsidyStartOn: string | null;
}

/** Increment 183: identifying / client information (FD 12 img6, FD 13 img5, FD 12 img4). */
export interface AssistanceIdentity {
  readonly createdOn: string;
  readonly agency: string;
  readonly jurisdiction: string | null;
  readonly county: string | null;
  readonly birthDate: string | null;
  readonly gender: string | null;
  readonly caseNumber: string;
  readonly adoptiveParents: { name: string; personNumber: string }[];
  readonly adoptiveProvider: { name: string; providerId: string } | null;
  readonly guardian: { name: string; providerId: string } | null;
  readonly decreeOn: string | null;
  readonly fosterCare: { removedOn: string; status: string; outcome: string | null } | null;
}

export interface AssistanceSigner {
  readonly name: string;
  readonly signedOn: string | null;
  readonly signature: string | null;
}

/** FD 12 Section B 4, inherited from the birth child's IV-E foster care episode (yes | no | null). */
export interface AssistanceSectionB4 {
  readonly approved: boolean;
  readonly removalCourtOrderOn: string | null;
  readonly vpaRemovalOn: string | null;
  readonly removedFromRelative: string | null;
  readonly deprived: string | null;
  readonly incomeAndResources: string | null;
  readonly afdcMet: string | null;
  readonly incomeAndAssetsMet: string | null;
}

export interface ExtendedDetail {
  readonly name: string;
  readonly type: string | null;
  readonly fromOn: string | null;
  readonly toOn: string | null;
  readonly hours: number | null;
  readonly condition: string | null;
}

/** The case worker's send page (increment 183). */
export interface AcaContext {
  readonly child: { name: string; personNumber: string; birthDate: string | null } | null;
  readonly caseworkerName: string;
  readonly ageTable: { from: string; to: string; minAge: number }[];
  readonly tprOn: string | null;
  readonly prior: { id: string; status: string; aca: FormResponse | null; resubmittable: boolean } | null;
}

export interface AssistanceView extends AssistanceRow {
  readonly version: number;
  readonly statusLabel: string;
  readonly formKey: string;
  readonly inherited: Record<string, unknown>;
  readonly aca: FormResponse | null;
  readonly acaStatus: string | null;
  readonly worksheet: FormResponse | null;
  readonly components: IveComponent[];
  readonly ruleRefs: string[];
  readonly outcomeBasis: { rule: string | null; citation: string } | null;
  readonly determinedAt: string | null;
  readonly narrative: string | null;
  readonly decisionNote: string | null;
  readonly caseworkerSignedOn: string | null;
  readonly identity: AssistanceIdentity;
  readonly caseworker: AssistanceSigner;
  readonly resubmission: AssistanceSigner | null;
  readonly sectionB4: AssistanceSectionB4 | null;
  readonly sectionC: { acaDate: string | null; acaStatus: string | null; decreeOn: string | null } | null;
  readonly extendedDetails: {
    disability: ExtendedDetail[];
    education: ExtendedDetail[];
    employment: ExtendedDetail[];
    barrier: ExtendedDetail[];
  } | null;
  readonly specialistSignature: string | null;
  readonly specialistSignedOn: string | null;
  readonly supervisorSignature: string | null;
  readonly supervisorSignedOn: string | null;
  readonly checks: { key: string; label: string; met: boolean; detail: string }[];
  readonly isSpecialist: boolean;
  readonly canAssign: boolean;
  readonly canReview: boolean;
}
