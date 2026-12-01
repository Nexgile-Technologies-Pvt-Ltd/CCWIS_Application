/** The person profile (increment 10). Section items are plain rows; field names follow the API. */
export type SectionItem = Record<string, string | number | boolean | null> & { id: string; version: number };

export interface ProfileSection {
  readonly restricted: boolean;
  readonly items: SectionItem[];
}

export interface PersonProfile {
  /** Increment 97 (CJAMS 18-21): null outside the configured ages or without the sensitive permission. */
  readonly extendedCare?: {
    fromAge: number;
    toAge: number;
    conditions: { key: string; met: boolean; source: string | null }[];
    anyMet: boolean;
  } | null;
  readonly id: string;
  readonly version: number;
  readonly personNumber: string;
  /** Increment 214 (Q8): the sequence number shown on screen as "Person ID". */
  readonly personNumberSeq?: number;
  /** Increment 214 (Q10): the photo document; null without the person-photo category or no photo. */
  readonly photoDocumentId?: string | null;
  /** Increment 214 (C-2.1): the current living arrangement and its description. */
  readonly livingArrangement?: string | null;
  readonly livingArrangementDescription?: string | null;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly birthDateEstimated: boolean;
  readonly sex: string | null;
  readonly primaryLanguage: string | null;
  readonly interpreterNeeded: boolean;
  readonly races: string[];
  readonly ethnicity: string | null;
  readonly tribalAffiliation: string | null;
  readonly deathDate: string | null;
  /** AFCARS prior adoption and guardianship (increment 36). */
  readonly priorAdoption?: string | null;
  readonly priorAdoptionOn?: string | null;
  readonly priorAdoptionIntercountry?: boolean | null;
  readonly priorGuardianship?: string | null;
  readonly priorGuardianshipOn?: string | null;
  /** A sealed birth identity (increment 29); returned only to holders of the permission. */
  readonly sealed?: boolean;
  /** Increment 158: set when this record was merged into another person (read-only, a banner). */
  readonly mergedIntoId?: string | null;
  readonly mergedInto?: { id: string; personNumber: string; personNumberSeq?: number; name: string } | null;
  readonly createdAt: string;
  readonly canSeeSensitive: boolean;
  /** Increment 88 (CJAMS person profile). */
  readonly namePrefix?: string | null;
  readonly nameSuffix?: string | null;
  readonly deathDateEstimated?: boolean;
  readonly secondaryLanguage?: string | null;
  readonly maritalStatus?: string | null;
  readonly maritalComment?: string | null;
  readonly usCitizen?: string | null;
  readonly citizenship?: string | null;
  readonly nationality?: string | null;
  readonly religion?: string | null;
  readonly occupation?: string | null;
  readonly physical?: Record<string, string | number | null> | null;
  /** Increment 149 (CJAMS person profile, video 1 f0012–f0019). */
  readonly middleName?: string | null;
  readonly motherMarried?: string | null;
  readonly icwaInquiry?: string | null;
  readonly icwaUnderDefinition?: string | null;
  /** Increment 179 (CJAMS Person Module r43–r47). */
  readonly icwaMembership?: string | null;
  readonly icwaTribeName?: string | null;
  readonly icwaLegalNotice?: string | null;
  readonly icwaNotifiedOn?: string | null;
  readonly secondaryCitizenship?: string | null;
  readonly sexOffenderChecked?: boolean;
  readonly judiciaryCaseSearch?: boolean;
  readonly safeHavenBaby?: boolean;
  readonly birthMatch?: boolean;
  readonly substanceExposedNewborn?: boolean;
  readonly senHistory?: { value: boolean; on: string; by: string }[];
  /** Increment 173 (CJAMS): the substance class, and Active or Historic substance-exposed newborn. */
  readonly senSubstanceClass?: string | null;
  readonly senStatus?: { status: 'active' | 'historic'; flaggedOn: string | null } | null;
  readonly sections: Record<string, ProfileSection>;
  readonly relationships: {
    id: string;
    type: string;
    direction: 'of' | 'is';
    otherPersonId: string;
    otherName: string;
    /** Increment 88: what the other person is to this one, by sex ("Biological mother"). */
    otherRole?: string;
    /** Who cares for whom when the relationship is a caregiving one. */
    caregiver?: 'this' | 'other' | null;
  }[];
}

/** A program assignment on a CPS or service case (increment 88; CJAMS program assignments). */
export interface ProgramAssignment {
  readonly id: string;
  readonly personId: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  readonly startOn: string;
  readonly endOn: string | null;
  readonly endReason: string | null;
  readonly ifpsAtRisk: boolean;
  readonly active: boolean;
  /** Increment 234 (grid column UPDATED BY). */
  readonly updatedBy?: string;
  readonly updatedByName?: string | null;
}

/** Increment 143: the sub areas offered per program area, and the roles that make a person collateral. */
export interface ProgramAssignmentSettings {
  readonly subAreas: Record<string, { subAreas: string[]; disabled: string[] }>;
  readonly collateralRoles: string[];
  /** Increment 234: areas only the system assigns (Out of Home); the screens leave them out. */
  readonly systemOnly?: string[];
}

/** Increment 234 (OOH-25): a parent offered the auxiliary program after a child's removal is approved. */
export interface ParentProgramPrompt {
  readonly personId: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly startOn: string;
  readonly programArea: string;
  readonly subProgramArea: string | null;
  readonly hasOpenAssignment: boolean;
}

/** Increment 149: `person.profile-rules` for every save mode and age group. */
export interface FieldRule {
  readonly required: boolean;
  readonly enabled: boolean;
  readonly shown: boolean;
}
export type AgeGroup = 'infant' | 'child' | 'adult' | 'unknown';
export interface ProfileRules {
  /** Increment 173: senEligibleUnderDays, the SEN checkbox's age limit (person.sen-settings). */
  readonly thresholds: { infantUnderMonths: number; adultFromYears: number; senEligibleUnderDays?: number };
  readonly rules: Record<'add' | 'update', Record<AgeGroup, Record<string, FieldRule>>>;
  /** Increment 179: follow-up questions, shown when the question they follow has the answer. */
  readonly followUps?: Record<string, { parent: string; parentValue: string; required: boolean } | null>;
}

/** Increment 115: a person's profile records and the kinds the profile tabs show. */
export interface RecordsView {
  /** Increment 149: the people related to the person (CJAMS Primary / Secondary Caregiver). */
  readonly relatedPersons?: { key: string; label: string }[];
  /** Video 10 (C-2.9): `minAge` of a kind and whether this person may have it recorded. */
  readonly kinds: { kind: string; form: string; label: string; minAge?: number; allowed?: boolean }[];
  /** Increment 229: the service case whose placement tab records this child's living arrangements. */
  readonly livingArrangementCase?: string | null;
  readonly items: {
    id: string;
    kind: string;
    answers: import('@ccwis/engine-forms').FormResponse;
    completedAt: string;
    /** Video 10 (C-2.3): the version an edit sends as If-Match. */
    version?: number;
    /** Video 10 (C-2.12): a NYTD survey's wave (age 17 baseline, 19 and 21 follow-ups). */
    wave?: { key: string; label: string };
  }[];
}

/** Increment 158 (F5): a person merge, as the merge history lists it. */
export interface PersonMergeRow {
  readonly id: string;
  readonly version: number;
  /** requested | returned | merged | unmerged */
  readonly status: string;
  readonly survivor: { id: string; personNumber?: string; personNumberSeq?: number; name?: string };
  readonly merged: { id: string; personNumber?: string; personNumberSeq?: number; name?: string };
  readonly reason: string;
  readonly requestedAt: string;
  readonly requestedByName: string | null;
  readonly requestedToName: string | null;
  readonly decisionNote: string | null;
  readonly mergedAt: string | null;
  readonly mergedByName: string | null;
  readonly unmergeReason: string | null;
  readonly unmergedAt: string | null;
  readonly unmergedByName: string | null;
  /** Rows moved and duplicates retired, per module and table. */
  readonly moves: readonly { module: string; table: string; moved: number; retired: number }[];
}

/**
 * Increment 230 (OOH-D-46): a hospitalization health record's structured details
 * (`health_record.details.hospitalization`; docs/briefs/increment-230.md). Dates are YYYY-MM-DD.
 */
export interface HospitalizationDetails {
  readonly erVisitOn?: string;
  readonly admittedOn?: string;
  readonly hospitalName: string;
  /** Code table `hospitalization-type`. */
  readonly hospitalizationType?: string;
  readonly overstay: 'yes' | 'no';
  readonly dischargedOn?: string;
  /** Code table `hospitalization-reason`. */
  readonly reason?: string;
  readonly overstayStartOn?: string;
  /** Code table `overstay-reason`. */
  readonly overstayReason?: string;
  readonly livingArrangementId?: string;
}

/** A health record's structured details by kind (only hospitalization so far). */
export interface HealthDetails {
  readonly hospitalization?: HospitalizationDetails;
}
