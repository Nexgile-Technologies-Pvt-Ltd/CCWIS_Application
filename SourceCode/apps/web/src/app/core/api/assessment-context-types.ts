/**
 * Increment 204 (A-15, A-16, B-16): `GET /casework/cases/:id/assessment-context` and
 * `GET /investigation/cases/:id/assessment-context` — the assessment pre-fill data of a service case
 * or a CPS case (API `common/assessment-context.ts`). Codes are raw; the web labels them.
 */
export interface StaffContact {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  /** Always null until the user directory carries a phone. */
  readonly phone: string | null;
}

export interface AssessmentContextPerson {
  readonly personId: string;
  readonly clientId: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly sex: string | null;
  readonly roles: readonly string[];
  readonly personRole: string | null;
  /** What the person is to the head of household ("Self" for the head). */
  readonly relationshipToHoh: string | null;
  readonly address: {
    readonly line1: string;
    readonly line2: string | null;
    readonly city: string;
    readonly state: string | null;
    readonly postalCode: string | null;
    readonly county: string | null;
  } | null;
  /** A confidential address the viewer may not see (address is then null). */
  readonly addressConfidential: boolean;
  readonly phone: { readonly type: string; readonly value: string } | null;
  readonly school: { readonly name: string; readonly grade: string | null } | null;
  /** Null unless the viewer holds the person sensitive read. */
  readonly health: {
    readonly summary: readonly { readonly type: string; readonly description: string }[];
    readonly medications: readonly {
      readonly description: string;
      readonly psychotropic: boolean;
      readonly provider: string | null;
    }[];
  } | null;
  readonly program: {
    readonly programArea: string;
    readonly subProgramArea: string | null;
    readonly startOn: string;
  } | null;
  /** Service case only (null on a CPS case). */
  readonly permanencyPlan: {
    readonly primaryGoal: string;
    readonly concurrentGoal: string | null;
    readonly goalSetOn: string;
    readonly targetOn: string | null;
  } | null;
  readonly custody: string | null;
  readonly placement: {
    readonly resource: string;
    readonly address: string | null;
    readonly setting: string;
    readonly startOn: string;
  } | null;
}

export interface AssessmentContextView {
  readonly recordType: 'investigation.case' | 'casework.service-case';
  readonly caseId: string;
  readonly caseNumber: string;
  readonly worker: StaffContact | null;
  readonly supervisor: StaffContact | null;
  readonly headOfHouseholdPersonId: string | null;
  readonly program: { readonly programArea: string; readonly subProgramArea: string | null } | null;
  readonly persons: readonly AssessmentContextPerson[];
  readonly healthIncluded: boolean;
  /** Increment 206: the agency's jurisdictions (option list `org.counties`, the exit survey). */
  readonly jurisdictions?: readonly { readonly id: string; readonly name: string }[];
}
