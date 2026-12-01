import { PROVIDER_INTERFACE_GRANTS, PROVIDER_INTERFACE_ROLE } from './provider.js';
import { ESIGN_SUPERVISOR_GRANTS, ESIGN_WORKER_GRANTS } from './esign.js';
import { DOCUMENT_SUPERVISOR_GRANTS } from './documents.js';
import { VENDOR_SUPERVISOR_GRANTS, VENDOR_WORKER_GRANTS } from './vendor.js';
import { FINANCE_DOCUMENT_GRANTS } from './finance-payables.js';
import { WORKLOAD_GRANTS } from './workload.js';

/** Increment 188 (IVE-FC-10): IV-E staff file and read case records on a determination. */
const IVE_DOCUMENT_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['documents.document.read', 'read'],
  ['documents.document.upload', 'use'],
  ['documents.category-case-records.access', 'use'],
];

/** Product role grants (product defaults; agencies change them by role configuration). */
export const ROLE_GRANTS: Readonly<Record<string, readonly [string, 'read' | 'use' | 'full'][]>> = {
  intake: [
    ['platform.session.read', 'read'],
    ['person.person.read', 'read'],
    // Q10-1 (9 October 2026): intake sees health and income.
    ['person.sensitive.read', 'use'],
    // Video 10 validation (C-2.5): the health sub-sections' uploads (psychotropic consent).
    ['documents.category-medical.access', 'use'],
    ['person.person.use', 'use'],
    ['intake.report.read', 'read'],
    ['intake.report.use', 'use'],
    ['config.code-table.read', 'read'],
    ['search.global.read', 'read'],
    ['workflow.queue.read', 'read'],
    // Increment 102 (CJAMS intake Document tab): file and read case records on a report.
    ['documents.document.read', 'read'],
    ['documents.document.upload', 'use'],
    ['documents.category-case-records.access', 'use'],
    // Increment 155 (CJAMS Education quarterly report cards).
    ['documents.category-education.access', 'use'],
    // Increment 214 (Q10): person photos.
    ['documents.category-person-photo.access', 'use'],
  ],
  casesup: [
    ...ESIGN_SUPERVISOR_GRANTS,
    // Increment 165: the team's workload (the grant's data scope limits the teams).
    ...WORKLOAD_GRANTS,
    // Increment 161: legal holds on documents.
    ...DOCUMENT_SUPERVISOR_GRANTS,
    ['platform.session.read', 'read'],
    // Guardianship and adoption assistance (increment 30; increment 272, ADR-014): the case
    // supervisor reads the agreements. The subsidy model's approvals use casework.case.approve (its
    // workflows, increment 271); finance.agreement.approve is the oversight grant that reads the
    // subsidy records beyond the case's own read rule (increment 285 removed the assistance
    // agreements it used to approve).
    ['finance.agreement.read', 'read'],
    ['finance.agreement.approve', 'use'],
    // Purchase authorizations (increment 45): the case supervisor approves the first level.
    ['finance.pa.read', 'read'],
    ['finance.pa.approve-supervisor', 'use'],
    // Youth credit checks (increment 51): the supervisor reads them.
    ['casework.credit-check.read', 'read'],
    // ICPC (increment 49): the supervisor reads the case's interstate requests.
    ['icpc.request.read', 'read'],
    // Ancillary payments (increment 47): the supervisor approves the funding.
    ['finance.ancillary.read', 'read'],
    ['finance.ancillary.approve-supervisor', 'use'],
    ['person.person.read', 'read'],
    ['person.sensitive.read', 'use'],
    // Video 10 validation (C-2.5): the health sub-sections' uploads (psychotropic consent).
    ['documents.category-medical.access', 'use'],
    ['person.person.use', 'use'],
    // Increment 158 (F5, PO 2026-11-01): the supervisor merges and unmerges person records, and
    // approves a caseworker's merge request.
    ['person.person.merge', 'use'],
    ['intake.report.read', 'read'],
    ['intake.report.decide', 'use'],
    // Increment 125 (CJAMS: the supervisor can edit the intake while reviewing it; the server allows
    // a change to a report waiting for approval only for the supervisor reviewing it).
    ['intake.report.use', 'use'],
    ['investigation.case.read', 'read'],
    ['investigation.case.approve', 'use'],
    ['investigation.case.assign', 'use'],
    // Increment 118 (CJAMS: with no worker chosen at screen-in the case stays with the approving
    // supervisor), so the supervisor can accept and work a case they kept.
    ['investigation.case.use', 'use'],
    ['casework.case.read', 'read'],
    ['court.record.read', 'read'],
    ['court.record.use', 'use'],
    ['finance.validation.read', 'read'],
    ['finance.validation.use', 'use'],
    ['icwa.record.read', 'read'],
    ['icwa.record.use', 'use'],
    ['casework.case.approve', 'use'],
    ['casework.case.assign', 'use'],
    ['provider.provider.read', 'read'],
    ['config.code-table.read', 'read'],
    ['search.global.read', 'read'],
    ['workflow.queue.read', 'read'],
    ['workflow.approval.decide', 'use'],
  ],
  caseworker: [
    ...ESIGN_WORKER_GRANTS,
    ['platform.session.read', 'read'],
    // Guardianship and adoption assistance (increment 30; increment 272, ADR-014): the family worker
    // reads and drafts the agreements. The subsidy workflows' submit uses casework.case.use.
    ['finance.agreement.read', 'read'],
    ['finance.agreement.use', 'use'],
    // Purchase authorizations (increment 45): the family worker requests flex-fund spending.
    ['finance.pa.read', 'read'],
    ['finance.pa.use', 'use'],
    // Youth credit checks (increment 51): the family worker verifies identity and reviews reports.
    ['casework.credit-check.read', 'read'],
    ['casework.credit-check.use', 'use'],
    // ICPC (increment 49): the family worker drafts and sends interstate placement requests.
    ['icpc.request.read', 'read'],
    ['icpc.request.use', 'use'],
    // Ancillary payments (increment 47): the family worker requests provider expenses.
    ['finance.ancillary.read', 'read'],
    ['finance.ancillary.use', 'use'],
    ['person.person.read', 'read'],
    ['person.sensitive.read', 'use'],
    // Video 10 validation (C-2.5): the health sub-sections' uploads (psychotropic consent).
    ['documents.category-medical.access', 'use'],
    ['person.person.use', 'use'],
    ['intake.report.read', 'read'],
    ['investigation.case.read', 'read'],
    ['investigation.case.use', 'use'],
    ['casework.case.read', 'read'],
    ['court.record.read', 'read'],
    ['court.record.use', 'use'],
    ['finance.validation.read', 'read'],
    ['finance.validation.use', 'use'],
    ['icwa.record.read', 'read'],
    ['icwa.record.use', 'use'],
    ['casework.case.use', 'use'],
    ['provider.provider.read', 'read'],
    ['config.code-table.read', 'read'],
    ['search.global.read', 'read'],
    ['workflow.queue.read', 'read'],
  ],
  // Directors oversee casework and, as the product default, approve removals out of hours (Q8-5).
  director: [
    ['platform.session.read', 'read'],
    // Increment 165: the workload of the teams in the director's scope.
    ...WORKLOAD_GRANTS,
    // Increment 118: decide approvals that were sent to another supervisor (covering an absence).
    ['workflow.approval.reassign', 'use'],
    // QA case review (increment 52): the director reads the cycles and their outcomes.
    ['reporting.qa-review.read', 'read'],
    ['person.person.read', 'read'],
    ['person.sensitive.read', 'use'],
    // Video 10 validation (C-2.5): the health sub-sections' uploads (psychotropic consent).
    ['documents.category-medical.access', 'use'],
    ['intake.report.read', 'read'],
    ['investigation.case.read', 'read'],
    ['investigation.case.approve', 'use'],
    ['casework.case.read', 'read'],
    ['court.record.read', 'read'],
    ['casework.case.approve', 'use'],
    ['casework.removal.approve-after-hours', 'use'],
    // AFCARS (increment 31, QA-2): the director approves the file for transmission.
    ['reporting.afcars.read', 'read'],
    ['reporting.afcars.approve', 'use'],
    // NYTD (increment 159): the director approves the file for transmission, as AFCARS.
    ['reporting.nytd.read', 'read'],
    ['reporting.nytd.approve', 'use'],
    // Purchase authorizations (increment 45): the program manager level.
    ['finance.pa.read', 'read'],
    ['finance.pa.approve-manager', 'use'],
    // Increment 168 (S3 Fin004): the director level above $5,000. One person approves one level, so
    // a purchase above $5,000 needs two people with this role while the manager level stays (Q168-1).
    ['finance.pa.approve-director', 'use'],
    ['provider.provider.read', 'read'],
    ['config.code-table.read', 'read'],
    ['search.global.read', 'read'],
    ['workflow.queue.read', 'read'],
    ['workflow.approval.decide', 'use'],
  ],
  // Title IV-E (increment 13): the specialist determines; the IV-E supervisor assigns and approves.
  ivespec: [
    ['platform.session.read', 'read'],
    ['person.person.read', 'read'],
    ['eligibility.ive.read', 'read'],
    ['eligibility.ive.use', 'use'],
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
    // Increment 188 (IVE-FC-10 Attachment): documents of the determinations they may read.
    ...IVE_DOCUMENT_GRANTS,
  ],
  ivesup: [
    ['platform.session.read', 'read'],
    ['person.person.read', 'read'],
    ['eligibility.ive.read', 'read'],
    ['eligibility.ive.assign', 'use'],
    ['eligibility.ive.approve', 'use'],
    ...IVE_DOCUMENT_GRANTS,
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
    ['workflow.approval.decide', 'use'],
  ],
  // Finance (increment 14): the fiscal worker builds payment runs; the fiscal supervisor approves.
  finworker: [
    ...VENDOR_WORKER_GRANTS,
    ...FINANCE_DOCUMENT_GRANTS,
    ['platform.session.read', 'read'],
    // Purchase authorization payments (increment 46): the finance worker reads authorized purchases.
    ['finance.pa.read', 'read'],
    // Ancillary payments (increment 47): the finance worker reviews before the fiscal supervisor.
    ['finance.ancillary.read', 'read'],
    ['finance.ancillary.review', 'use'],
    // Q47-2 (increment 58): open a case's finance records from an approval item.
    ['finance.case.read', 'use'],
    ['workflow.approval.decide', 'use'],
    ['finance.payment.read', 'read'],
    ['finance.payment.use', 'use'],
    ['finance.validation.read', 'read'],
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
  ],
  fiscalsup: [
    ...VENDOR_SUPERVISOR_GRANTS,
    ...FINANCE_DOCUMENT_GRANTS,
    ['platform.session.read', 'read'],
    // Purchase authorizations (increment 45): the fiscal supervisor level.
    ['finance.pa.read', 'read'],
    ['finance.pa.approve-fiscal', 'use'],
    ['finance.ancillary.read', 'read'],
    ['finance.case.read', 'use'],
    ['finance.payment.read', 'read'],
    ['finance.payment.approve', 'use'],
    ['finance.validation.read', 'read'],
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
    ['workflow.approval.decide', 'use'],
  ],
  // AFCARS data lead (increment 31, QA-3): generates the file, works the errors, sends it for approval.
  // State compact administrator for ICPC (increment 49): reviews, sends and records decisions.
  state: [
    ['platform.session.read', 'read'],
    ['icpc.request.read', 'read'],
    ['icpc.request.approve', 'use'],
    // Youth credit checks (increment 51): the state batch administrator.
    ['casework.credit-check.read', 'read'],
    ['casework.credit-check.batch', 'use'],
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
    ['workflow.approval.decide', 'use'],
  ],
  qa: [
    ['platform.session.read', 'read'],
    // QA case review (increment 52): the QA lead and reviewers.
    ['reporting.qa-review.read', 'read'],
    ['reporting.qa-review.use', 'use'],
    ['reporting.qa-review.manage', 'use'],
    // Q52-2 (increment 63): QA reviewers read the cases a cycle sampled, while it is open.
    ['casework.case.read', 'read'],
    ['casework.case.qa-read', 'use'],
    // Q63-2 (increment 75): on a sampled case, also the court, ICWA and finance tabs. Remove a
    // permission from the role to close that tab to QA.
    ['court.record.read', 'read'],
    ['icwa.record.read', 'read'],
    ['finance.agreement.read', 'read'],
    ['finance.pa.read', 'read'],
    ['finance.ancillary.read', 'read'],
    ['reporting.afcars.read', 'read'],
    ['reporting.afcars.use', 'use'],
    // Increment 57: the data lead finds the child behind an encrypted record number (audited).
    ['reporting.afcars.reveal', 'use'],
    // NYTD (increment 159): the data lead generates the file, works the errors, sends it.
    ['reporting.nytd.read', 'read'],
    ['reporting.nytd.use', 'use'],
    ['person.person.read', 'read'],
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
  ],
  [PROVIDER_INTERFACE_ROLE]: PROVIDER_INTERFACE_GRANTS,
  appeal: [
    ['platform.session.read', 'read'],
    ['person.person.read', 'read'],
    ['intake.report.read', 'read'],
    ['investigation.case.read', 'read'],
    ['appeal.case.use', 'use'],
    ['config.code-table.read', 'read'],
    ['workflow.queue.read', 'read'],
  ],
};
