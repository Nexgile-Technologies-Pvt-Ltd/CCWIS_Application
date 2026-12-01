import { boolean, date, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { serviceCase } from './casework.js';
import { softDelete, standardColumns } from './columns.js';
import { person } from './person.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `icwa` (data model §2.10; 25 CFR 23; MN RFP FR5; increment 16): the Indian Child Welfare
 * Act inquiry, tribal affiliation, determination and notices. Records belong to the child, not to
 * a case, so one determination is reused across cases (FR5.15).
 */
export const icwaSchema = pgSchema('icwa');

const child = () => ({
  ...standardColumns,
  agencyId: agencyIdColumn().references(() => agency.id),
  childPersonId: uuid('child_person_id')
    .notNull()
    .references(() => person.id),
});

/** Who was asked whether the child is or may be an Indian child, and what they said (25 CFR 23.107). */
export const icwaInquiry = icwaSchema
  .table(
    'inquiry',
    {
      ...child(),
      ...softDelete,
      caseId: uuid('case_id').references(() => serviceCase.id),
      askedOn: date('asked_on').notNull(),
      /** Code value (icwa-respondent): parent, extended family, child, custodian, other. */
      respondent: text('respondent').notNull(),
      respondentName: text('respondent_name'),
      /** Code value (icwa-response): reason-to-know, no-reason-to-know, unknown. */
      response: text('response').notNull(),
      tribesNamed: text('tribes_named').array().notNull().default([]),
      note: text('note'),
    },
    () => [tenantIsolation('inquiry')],
  )
  .enableRLS();

/** One authoritative affiliation per child and tribe, with source and effective dates (FR5.1–5.5). */
export const tribalAffiliation = icwaSchema
  .table(
    'tribal_affiliation',
    {
      ...child(),
      /** Code value (tribe). */
      tribe: text('tribe').notNull(),
      /** Code value (affiliation-status): member, eligible, claimed. */
      status: text('status').notNull(),
      source: text('source').notNull(),
      effectiveOn: date('effective_on').notNull(),
      endedOn: date('ended_on'),
      reason: text('reason'),
    },
    () => [tenantIsolation('tribal_affiliation')],
  )
  .enableRLS();

/** The child's ICWA determination: provisional, confirmed by the supervisor, or does not apply. */
export const icwaDetermination = icwaSchema
  .table(
    'determination',
    {
      ...child(),
      versionNo: integer('version_no').notNull(),
      /** provisional | submitted | confirmed | returned | superseded */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      applies: boolean('applies').notNull(),
      /** Code value (tribe) of the child's tribe for ICWA purposes when several claim the child. */
      tribe: text('tribe'),
      basis: text('basis').notNull(),
      determinedOn: date('determined_on').notNull(),
      /** Earlier actions taken without ICWA protections need review (FR5.18–5.19). */
      retroactiveReview: boolean('retroactive_review').notNull().default(false),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
    },
    () => [tenantIsolation('determination')],
  )
  .enableRLS();

/** One notice instance per proceeding covers every tribe, the BIA and the parents (FR5.49–5.52). */
export const icwaNotice = icwaSchema
  .table(
    'notice',
    {
      ...child(),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      /** The hearing the notice is for (court module id; no cross-schema query). */
      hearingId: uuid('hearing_id'),
      hearingOn: date('hearing_on').notNull(),
      /** draft | sent */
      status: text('status').notNull(),
      sentOn: date('sent_on'),
      /** Code value (notice-method): registered-mail, certified-mail, electronic. */
      method: text('method'),
      note: text('note'),
    },
    () => [tenantIsolation('notice')],
  )
  .enableRLS();

export const icwaNoticeRecipient = icwaSchema
  .table(
    'notice_recipient',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      noticeId: uuid('notice_id')
        .notNull()
        .references(() => icwaNotice.id),
      /** tribe | bia | parent | custodian */
      kind: text('kind').notNull(),
      /** Code value (tribe) or the person's name. */
      name: text('name').notNull(),
      receivedOn: date('received_on'),
      /** Code value (tribal-response): member, eligible, not-member, will-intervene, declines, no-response. */
      response: text('response'),
      respondedOn: date('responded_on'),
    },
    () => [tenantIsolation('notice_recipient')],
  )
  .enableRLS();

/**
 * Transfer of jurisdiction to tribal court (25 CFR 23.115–23.119; MN RFP `mn-wf-icwa-transfer-
 * jurisdiction`, FR5.78–5.84; increment 22): who asked and when, objections, the state court's
 * good-cause finding at a hearing, and the outcome for the child and case.
 */
export const jurisdictionTransfer = icwaSchema
  .table(
    'jurisdiction_transfer',
    {
      ...child(),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      /** Code value (tribe): the tribe whose court would take the case. */
      tribe: text('tribe').notNull(),
      /** Code value (transfer-requester): parent, indian-custodian, tribe. */
      requestedBy: text('requested_by').notNull(),
      requestedOn: date('requested_on').notNull(),
      /** Increment 79 (Minn. Stat. 260.763 subd. 4): written-motion | oral-on-record (code table transfer-request-method). */
      requestMethod: text('request_method'),
      objectedBy: text('objected_by'),
      objection: text('objection'),
      /** The hearing the court made its findings at (court module id; no cross-schema query). */
      findingsHearingId: uuid('findings_hearing_id'),
      findingsOn: date('findings_on'),
      /** The state court found good cause to deny the transfer (25 CFR 23.118). */
      goodCauseToDeny: boolean('good_cause_to_deny'),
      /** Increment 79 (Minn. Stat. 260.763 subd. 5): the ground of good cause (code table transfer-good-cause). */
      goodCauseReason: text('good_cause_reason'),
      findingsNote: text('findings_note'),
      /** requested | pending (increment 179: ordered, waiting for the tribal court) | decided */
      status: text('status').notNull(),
      /**
       * Increment 179: the district court ordered the transfer and keeps jurisdiction, with reviews
       * every 90 days, until the tribal court exercises it (Minn. R. Juv. Prot. P. 31.01 subd. 7).
       */
      orderedOn: date('ordered_on'),
      /** Code value (transfer-outcome): transferred, tribal-court-declined, denied, withdrawn. */
      outcome: text('outcome'),
      outcomeOn: date('outcome_on'),
      note: text('note'),
    },
    () => [tenantIsolation('jurisdiction_transfer')],
  )
  .enableRLS();

/**
 * Records the agency shares with a child's tribe (increment 79; Q22-1): access to the agency case file
 * on the tribe's request at any stage (Minn. Stat. 260.771 subd. 2d, 260.761 subd. 6a and subd. 2(g)),
 * the placement record within 14 days of a request (25 CFR 23.141), and the records that follow a
 * transfer of jurisdiction (25 CFR 23.119). The court's own file is sent by the court administrator
 * (Minn. R. Juv. Prot. P. 31.03), not here. The agency may require a data-protection agreement first.
 */
export const tribalDisclosure = icwaSchema
  .table(
    'tribal_disclosure',
    {
      ...child(),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      /** Code value (tribe). */
      tribe: text('tribe').notNull(),
      /** Code value (disclosure-kind): case-file, placement-record, transfer. */
      kind: text('kind').notNull(),
      /** Code values (disclosure-content): what is shared. */
      contents: text('contents').array().notNull(),
      requestedOn: date('requested_on').notNull(),
      dueOn: date('due_on'),
      /** The transfer of jurisdiction that opened it (kind transfer). */
      transferId: uuid('transfer_id').references(() => jurisdictionTransfer.id),
      /** requested | approved | returned | disclosed */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      note: text('note'),
      submittedBy: uuid('submitted_by'),
      decidedBy: uuid('decided_by'),
      decisionNote: text('decision_note'),
      /** Code value (disclosure-method). */
      method: text('method'),
      disclosedOn: date('disclosed_on'),
      disclosedBy: uuid('disclosed_by'),
      /** Case documents shared (document module ids; no cross-schema query). */
      documentIds: uuid('document_ids').array(),
      /** The tribe's data-protection agreement on file, when the agency requires one. */
      dataAgreementRef: text('data_agreement_ref'),
    },
    () => [tenantIsolation('tribal_disclosure')],
  )
  .enableRLS();

/**
 * MIFPA early notice to a tribe (increment 80; Q22-3): beyond ICWA's court notices, Minnesota requires
 * notice to every possible tribe within 24 hours of a family assessment or investigation and of a
 * missing child, within 7 days when services start, and within 7 business days of a voluntary
 * placement, by telephone and by email or fax (Minn. Stat. 260.761 subd. 2(a)-(b), subd. 8;
 * 260E.18; 260.765 subd. 2). One row per tribe; due times come from `icwa.notice-timeframes`.
 */
export const icwaEarlyNotice = icwaSchema
  .table(
    'early_notice',
    {
      ...child(),
      caseId: uuid('case_id')
        .notNull()
        .references(() => serviceCase.id),
      /** Code value (tribe). */
      tribe: text('tribe').notNull(),
      /** Code value (early-notice-event): assessment, services, voluntary-placement, missing-child. */
      event: text('event').notNull(),
      eventAt: timestamp('event_at', { withTimezone: true }).notNull(),
      dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
      /** Telephone notice: when, and whom the worker spoke to. */
      phoneAt: timestamp('phone_at', { withTimezone: true }),
      phoneContact: text('phone_contact'),
      /** Written notice: when, and how (code table early-notice-written: email, fax). */
      writtenAt: timestamp('written_at', { withTimezone: true }),
      writtenMethod: text('written_method'),
      /** due | sent */
      status: text('status').notNull(),
      /** Sent after the due time. */
      late: boolean('late'),
      note: text('note'),
    },
    () => [tenantIsolation('early_notice')],
  )
  .enableRLS();
