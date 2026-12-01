import { boolean, date, integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { standardColumns } from './columns.js';
import { icwaSchema, jurisdictionTransfer } from './icwa.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Increment 179 (fidelity audit ICWA-16 to ICWA-21; product owner Q16/Q22: "check the MN requirements
 * and build it accordingly"): the Minnesota Indian Family Preservation Act records beyond notice and
 * transfer. Every record belongs to the child and names the service case it was made on.
 */
const childOnCase = () => ({
  ...standardColumns,
  agencyId: agencyIdColumn().references(() => agency.id),
  childPersonId: uuid('child_person_id')
    .notNull()
    .references(() => person.id),
  caseId: uuid('case_id')
    .notNull()
    .references(() => serviceCase.id),
});

/**
 * A reporting period of active efforts (Minn. Stat. 260.762; 25 CFR 23.120): the efforts made in it
 * and the adequacy determination by the supervisor or the court.
 */
export const activeEffortPeriod = icwaSchema
  .table(
    'active_effort_period',
    {
      ...childOnCase(),
      periodFrom: date('period_from').notNull(),
      periodTo: date('period_to').notNull(),
      /** open | complete */
      status: text('status').notNull(),
      /** Code value (active-efforts-adequacy): adequate, not-adequate. */
      adequacy: text('adequacy'),
      /** Code value (active-efforts-determined-by): supervisor, court. */
      determinedBy: text('determined_by'),
      /** The hearing of a court determination (court module id; no cross-schema query). */
      hearingId: uuid('hearing_id'),
      determinedOn: date('determined_on'),
      /** The determination is about active efforts, distinct from reasonable efforts (25 CFR 23.2). */
      distinctFromReasonable: boolean('distinct_from_reasonable'),
      determinationNote: text('determination_note'),
      completedOn: date('completed_on'),
    },
    () => [tenantIsolation('active_effort_period')],
  )
  .enableRLS();

/** One active effort, by the ten elements of Minn. Stat. 260.762 subd. 2a(b). */
export const activeEffort = icwaSchema
  .table(
    'active_effort',
    {
      ...childOnCase(),
      effortOn: date('effort_on').notNull(),
      /** Code value (active-effort-element). */
      element: text('element').notNull(),
      description: text('description').notNull(),
      /** The provider, tribal representative or family member involved. */
      partners: text('partners'),
      familyResponse: text('family_response'),
      outcome: text('outcome'),
      /** The case contact note it was recorded from (casework module id). */
      contactId: uuid('contact_id'),
      /** Recorded once for several siblings: the same id on each child's entry. */
      siblingGroupId: uuid('sibling_group_id'),
    },
    () => [tenantIsolation('active_effort')],
  )
  .enableRLS();

/**
 * The placement preference applied to a placement of an Indian child (Minn. Stat. 260.773; 25
 * U.S.C. 1915; 25 CFR 23.129–23.132): the order used, the category, the diligent search and any
 * deviation with good cause and the tribe's input.
 */
export const placementPreference = icwaSchema
  .table(
    'placement_preference',
    {
      ...childOnCase(),
      /** The placement (casework module id), when it is recorded there. */
      placementId: uuid('placement_id'),
      placedOn: date('placed_on').notNull(),
      /** temporary (260.773 subd. 3) | permanency (subd. 4). */
      proceeding: text('proceeding').notNull(),
      /** state | tribe: the tribe's own order by resolution (subd. 2). */
      orderSource: text('order_source').notNull(),
      /** The tribe's order, category keys first to last, when orderSource is tribe. */
      tribeOrder: text('tribe_order').array(),
      /** Code value (icwa-preference-temporary or icwa-preference-permanency); `none` outside the order. */
      category: text('category').notNull(),
      /** 1 = the first preference; null outside the order. */
      rank: integer('rank'),
      searchOn: date('search_on'),
      searchNote: text('search_note'),
      extendedFamilyConsidered: boolean('extended_family_considered').notNull().default(false),
      tribalHomeConsidered: boolean('tribal_home_considered').notNull().default(false),
      /** The preference of the child or parent was considered (subd. 6). */
      preferenceConsidered: boolean('preference_considered').notNull().default(false),
      deviation: boolean('deviation').notNull(),
      /** Code value (preference-good-cause), subd. 10(2)(i)–(iv). */
      goodCause: text('good_cause'),
      goodCauseNote: text('good_cause_note'),
      courtFindingOn: date('court_finding_on'),
      /** Code value (tribal-placement-input): concur, object, alternative. */
      tribalInput: text('tribal_input'),
      tribalInputOn: date('tribal_input_on'),
      tribalInputNote: text('tribal_input_note'),
    },
    () => [tenantIsolation('placement_preference')],
  )
  .enableRLS();

/** A qualified expert witness for a proceeding (Minn. Stat. 260.771 subd. 6; 25 CFR 23.122). */
export const expertWitness = icwaSchema
  .table(
    'expert_witness',
    {
      ...childOnCase(),
      fullName: text('full_name').notNull(),
      /** Code value (tribe) of the witness's own affiliation, when any. */
      tribe: text('tribe'),
      organization: text('organization'),
      contact: text('contact'),
      /** Code value (qew-qualification), the order of 260.771 subd. 6(b) and (d). */
      qualification: text('qualification').notNull(),
      /** The diligent efforts to find a tribally designated expert first (subd. 6(c)). */
      diligentEfforts: text('diligent_efforts'),
      /** Code value (qew-proceeding): placement, permanency, tpr. */
      proceeding: text('proceeding').notNull(),
      /** The hearing (court module id; no cross-schema query). */
      hearingId: uuid('hearing_id'),
      /** No expert needed, e.g. custody goes to a parent (subd. 6(a)). */
      exceptionReason: text('exception_reason'),
      testimonyOn: date('testimony_on'),
      testimonySummary: text('testimony_summary'),
      /** The credentials or affidavit (documents module id). */
      documentId: uuid('document_id'),
    },
    () => [tenantIsolation('expert_witness')],
  )
  .enableRLS();

/**
 * An emergency removal of an Indian child (Minn. Stat. 260.758; 25 U.S.C. 1922; 25 CFR 23.113): a
 * hearing within 72 hours excluding weekends and holidays, and never more than 30 days unless the
 * court makes the three findings of subd. 5(c).
 */
export const emergencyProceeding = icwaSchema
  .table(
    'emergency_proceeding',
    {
      ...childOnCase(),
      /** The removal (casework module id) that opened it, when it came from one. */
      removalId: uuid('removal_id'),
      removedAt: timestamp('removed_at', { withTimezone: true }).notNull(),
      /** The risk of imminent physical damage or harm (subd. 3). */
      imminentHarm: text('imminent_harm'),
      tribeContactEfforts: text('tribe_contact_efforts'),
      hearingDueAt: timestamp('hearing_due_at', { withTimezone: true }).notNull(),
      hearingHeldOn: date('hearing_held_on'),
      hearingId: uuid('hearing_id'),
      endsBy: date('ends_by').notNull(),
      /** active | ended */
      status: text('status').notNull(),
      extendedOn: date('extended_on'),
      extensionNote: text('extension_note'),
      endedOn: date('ended_on'),
      /** Code value (emergency-end-reason). */
      endReason: text('end_reason'),
    },
    () => [tenantIsolation('emergency_proceeding')],
  )
  .enableRLS();

/**
 * A review while a transfer to tribal court is pending: the district court keeps jurisdiction and
 * reviews the case every 90 days until the tribal court exercises it (Minn. R. Juv. Prot. P. 31.01
 * subd. 7).
 */
export const transferReview = icwaSchema
  .table(
    'transfer_review',
    {
      ...childOnCase(),
      transferId: uuid('transfer_id')
        .notNull()
        .references(() => jurisdictionTransfer.id),
      dueOn: date('due_on').notNull(),
      /** due | held | closed */
      status: text('status').notNull(),
      heldOn: date('held_on'),
      hearingId: uuid('hearing_id'),
      note: text('note'),
    },
    () => [tenantIsolation('transfer_review')],
  )
  .enableRLS();

/**
 * A parent's or Indian custodian's voluntary consent (25 U.S.C. 1913; 25 CFR 23.125–23.128): in
 * writing, before a judge who certifies it was explained and understood, not before or within 10
 * days after the child's birth; and its withdrawal.
 */
export const voluntaryConsent = icwaSchema
  .table(
    'voluntary_consent',
    {
      ...childOnCase(),
      consentingPersonId: uuid('consenting_person_id')
        .notNull()
        .references(() => person.id),
      /** Code value (consent-by): parent, indian-custodian. */
      consentBy: text('consent_by').notNull(),
      /** Code value (consent-type): foster-care, tpr, adoption. */
      consentType: text('consent_type').notNull(),
      consentOn: date('consent_on').notNull(),
      judge: text('judge').notNull(),
      court: text('court').notNull(),
      /** Code value (consent-language): english, interpreted. */
      explainedIn: text('explained_in').notNull(),
      interpreterLanguage: text('interpreter_language'),
      /** The judge's certificate (documents module id). */
      documentId: uuid('document_id'),
      /** executed | withdrawn */
      status: text('status').notNull(),
      finalDecreeOn: date('final_decree_on'),
      withdrawnOn: date('withdrawn_on'),
      childReturnedOn: date('child_returned_on'),
      note: text('note'),
    },
    () => [tenantIsolation('voluntary_consent')],
  )
  .enableRLS();
