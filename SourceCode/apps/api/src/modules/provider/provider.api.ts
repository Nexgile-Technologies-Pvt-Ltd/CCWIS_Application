import type { Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `provider` module: a read model of providers (data model §2.12). The
 * provider product is separate; its adapter will fill this read model (increment 8 seeds it).
 */
export interface ProviderView {
  readonly id: string;
  readonly externalId: string;
  readonly name: string;
  readonly type: string;
  readonly licenceStatus: string;
  readonly capacity: number;
  readonly county: string | null;
  /** Increment 183 (FD 11 img37 Provider Address): one line, from the provider product; null when not sent. */
  readonly address: string | null;
  /** A kinship home: the provider product's kin attribute, read from its type (Q56-1; increment 67). */
  readonly kin: boolean;
  /**
   * Increment 250 (spec part B, B6): the Search Provider results and the Add Provider PLACEMENT
   * DETAILS, from the provider product; null (false for `preferred`) when not sent.
   */
  readonly phone: string | null;
  /** "Provider Organization Name". */
  readonly organizationName: string | null;
  /** "Primary Worker / Licensing Co-ordinator": a name from the provider product. */
  readonly primaryWorker: string | null;
  readonly programName: string | null;
  readonly preferred: boolean;
  /** Code value (placement-provider-category). */
  readonly category: string | null;
  /** PUBLIC/PRIVATE (provider-sector), from the search attributes. */
  readonly sector: 'public' | 'private' | null;
  /** The placement structures (placement-structure codes) the provider offers; 243 pre-fills from them. */
  readonly placementStructures: readonly string[];
  /** "Agency office", from the search attributes; null when not sent. */
  readonly agencyOffice: string | null;
}

/** A family home's household for federal reporting (Q38-1; increment 56). */
export interface ProviderHousehold {
  readonly providerId: string;
  /** The home is a kinship home (AFCARS (e)(8) relative; increment 67). */
  readonly kin: boolean;
  /** Code value (household-marital-status). */
  readonly maritalStatus: string | null;
  readonly members: readonly {
    /** 1 = first caregiver, 2 = second caregiver; null for other household members. */
    caregiverPosition: number | null;
    /** Increment 189 (GAP-14). */
    givenName?: string;
    familyName?: string;
    birthDate: string | null;
    /** Increment 269 (GAP1-18): the last four digits of the social security number, when sent. */
    ssnLast4?: string | null;
    sex: string | null;
    races: readonly string[];
    ethnicity: string | null;
    tribalMembership: string | null;
    fromOn: string;
    toOn: string | null;
  }[];
}

/** Increment 189 (OOH-28; MAP r236-251): the CJAMS Search Provider criteria (all optional). */
export interface ProviderSearch {
  readonly sector?: 'public' | 'private' | undefined;
  readonly firstName?: string | undefined;
  readonly middleName?: string | undefined;
  readonly lastName?: string | undefined;
  readonly providerName?: string | undefined;
  readonly childCharacteristic?: string | undefined;
  /** Increment 189: the provider type (provider-type code). Kept beside `placementStructure`. */
  readonly structure?: string | undefined;
  /** Increment 250 (B6 "Placement Structure"): a placement-structure code the provider offers. */
  readonly placementStructure?: string | undefined;
  /** Increment 189: the provider's county. Kept; B6 names the filter "Agency office". */
  readonly localDepartment?: string | undefined;
  /** Increment 250 (B6 "Agency office"): the provider's agency office, else its county. */
  readonly agencyOffice?: string | undefined;
  readonly bundledService?: string | undefined;
  readonly zip?: string | undefined;
  readonly providerId?: string | undefined;
  readonly youngestAge?: number | undefined;
  readonly oldestAge?: number | undefined;
  readonly gender?: string | undefined;
  /** Increment 250 (B6 "Choose Age"): one age the provider must accept. */
  readonly age?: number | undefined;
  /** Increment 237 (OOH-41): a vendor service type the provider offers (service-log-service-type). */
  readonly serviceType?: string | undefined;
}

export interface ProviderDirectory {
  /**
   * Increment 250 (B6 kinship messages): per provider, the children (person ids) approved for a
   * kinship home; null when the provider product has not sent the list. Kept out of `ProviderView`
   * so case views that embed the provider do not carry other children's ids.
   */
  kinshipChildren(tx: Tx, providerIds: readonly string[]): Promise<Map<string, readonly string[] | null>>;
  get(tx: Tx, id: string): Promise<ProviderView>;
  list(tx: Tx): Promise<ProviderView[]>;
  /** Increment 189 (OOH-28): the providers meeting the CJAMS Search Provider criteria. */
  search?(tx: Tx, criteria: ProviderSearch): Promise<ProviderView[]>;
  households(tx: Tx, providerIds: readonly string[]): Promise<ProviderHousehold[]>;
  /**
   * Increment 269 (GAP1-18): the full social security number of the provider's current caregiver at
   * `position` (1 or 2), or null. The caller checks the reveal permission and audits the reveal.
   */
  memberSsn?(tx: Tx, providerId: string, position: number): Promise<string | null>;
}
export const PROVIDER_DIRECTORY = Symbol('PROVIDER_DIRECTORY');
