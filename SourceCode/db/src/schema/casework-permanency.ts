import { boolean, date, integer, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { caseworkSchema, owned } from './casework.js';
import { person } from './person.js';
import { tenantIsolation } from './tenancy.js';

/**
 * Adoption of a child in care, up to finalisation (model2.json `rfs-adoption` stages 1–15;
 * increment 21): matching, the adoptive family and home study, the pre-adoptive placement, the
 * disclosure checklist (approved by the supervisor) and the decree. Subsidy agreements and the
 * adoption case after finalisation are later work.
 */
export const adoption = caseworkSchema
  .table(
    'adoption',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** planning | matched | placed | finalised | withdrawn */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      diligentSearchOn: date('diligent_search_on'),
      matchingReviewOn: date('matching_review_on'),
      /** Code values (adoption-recruitment): exchanges and specific recruitment used. */
      recruitment: text('recruitment').array().notNull().default([]),
      adoptiveProviderId: uuid('adoptive_provider_id'),
      homeStudyApprovedOn: date('home_study_approved_on'),
      selectedOn: date('selected_on'),
      disclosureResponseId: uuid('disclosure_response_id'),
      /** none | submitted | approved | returned */
      disclosureStatus: text('disclosure_status').notNull().default('none'),
      disclosureNote: text('disclosure_note'),
      finalisedOn: date('finalised_on'),
      withdrawnReason: text('withdrawn_reason'),
      /**
       * AFCARS 1355.44(h) (increment 38): the adoptive family's marital status, the child's
       * relationship to them (several), and whether the adoption is intra-, inter-jurisdictional or
       * intercountry. Code values adoptive-marital-status, adoptive-relationship, adoption-jurisdiction.
       */
      adoptiveMaritalStatus: text('adoptive_marital_status'),
      adoptiveRelationship: text('adoptive_relationship').array().notNull().default([]),
      adoptionJurisdiction: text('adoption_jurisdiction'),
      /** Break the link (FD 07 §17; increment 29): none | submitted | approved | returned */
      breakStatus: text('break_status').notNull().default('none'),
      breakCourtOrderOn: date('break_court_order_on'),
      /** Increment 189 (ADP-29): Date Agreement Signed (the adoptive placement agreement). */
      breakAgreementSignedOn: date('break_agreement_signed_on'),
      adoptiveGivenName: text('adoptive_given_name'),
      adoptiveFamilyName: text('adoptive_family_name'),
      breakNote: text('break_note'),
      /** The child's new person record and the confidential adoption case, once approved. */
      newPersonId: uuid('new_person_id'),
      adoptionCaseId: uuid('adoption_case_id'),
      /** Increment 178: the CJAMS adoption planning steps (form casework.adoption-planning). */
      planningResponseId: uuid('planning_response_id'),
      /**
       * Increment 280 (ADP1-33): the "Unknown parent" person the worker added to the case when the
       * TPR recommendation says the information for either parent is unknown (one per adoption).
       */
      unknownParentPersonId: uuid('unknown_parent_person_id').references(() => person.id),
    },
    () => [tenantIsolation('adoption')],
  )
  .enableRLS();

/**
 * Guardianship by a relative from foster care (reference GAP flow, FD 06; increment 43): the relative's
 * home, the signed application, the suitability report and the disclosure checklist, then the
 * court's order of custody and guardianship. Carries the AFCARS 1355.44(h) family facts.
 */
export const guardianship = caseworkSchema
  .table(
    'guardianship',
    {
      ...owned(),
      childPersonId: uuid('child_person_id')
        .notNull()
        .references(() => person.id),
      /** planning | finalised | withdrawn */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      guardianProviderId: uuid('guardian_provider_id'),
      applicationOn: date('application_on'),
      homeStudyOn: date('home_study_on'),
      disclosureOn: date('disclosure_on'),
      finalisedOn: date('finalised_on'),
      withdrawnReason: text('withdrawn_reason'),
      /** Code values adoptive-marital-status, adoptive-relationship, adoption-jurisdiction (AFCARS (h)). */
      maritalStatus: text('marital_status'),
      relationship: text('relationship').array().notNull().default([]),
      jurisdiction: text('jurisdiction'),
      /**
       * Increment 178 (CJAMS GAP): the application and disclosure checklist (forms, each approved by
       * the supervisor: none | submitted | returned | approved) and when the closing checklist was saved.
       */
      applicationResponseId: uuid('application_response_id'),
      applicationStatus: text('application_status').notNull().default('none'),
      disclosureResponseId: uuid('disclosure_response_id'),
      disclosureStatus: text('disclosure_status').notNull().default('none'),
      closingCompletedOn: date('closing_completed_on'),
      /**
       * Increment 269 (GAP1-18): the provider whose household gives the secondary guardian (the
       * primary guardian's provider when null and that household has a second caregiver).
       */
      secondaryProviderId: uuid('secondary_provider_id'),
      /** Increment 269 (GAP1-21, D-1): the application's signatures (primary, secondary, director). */
      applicationSignatures: jsonb('application_signatures').$type<GapSignatures>().notNull().default({}),
      /**
       * Increment 270 (GAP2-19, GAP3-9): the closing checklist's first item, "Caregiver completed a
       * comprehensive home study", ticked by the worker (the other four come from the records).
       */
      homeStudyConfirmed: boolean('home_study_confirmed').notNull().default(false),
      /**
       * Increment 276 (GAP3-18…3-20): the day the guardianship became active (the guardianship
       * start: the agreement start), set when `casework.guardianship-activation` says so (default:
       * the first approved subsidy rate period). Null while it is not active.
       */
      activeOn: date('active_on'),
    },
    () => [tenantIsolation('guardianship')],
  )
  .enableRLS();

/**
 * Increment 269 (GAP1-21; product decision D-1, native e-signature typed and drawn): a signature on
 * the guardianship application, captured on the pad (a PNG data URL) or as the typed name.
 */
export interface GapSignature {
  readonly method: 'typed' | 'drawn';
  readonly typedName: string;
  /** PNG data URL of the drawing (method drawn), else null. */
  readonly dataUrl: string | null;
  readonly capturedAt: string;
  readonly capturedBy: string;
}
/** Signatures by signer: the primary guardian, guardian two and the director or designee. */
export type GapSignatures = Partial<Record<'primary' | 'secondary' | 'director', GapSignature>>;
