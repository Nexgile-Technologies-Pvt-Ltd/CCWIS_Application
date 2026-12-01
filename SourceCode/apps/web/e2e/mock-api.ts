import type { Page, Route } from '@playwright/test';
import { EXIT_OPTIONS, EXIT_OPTIONS_PATH } from './fixtures-exit-266';
import { CODE_SOURCES } from './mock-code-sources';
import { personCardMock } from './fixtures-person-card';
import { CASE_COMPLETED, CASE_OVERDUE, REPORT_SCREENED_OUT } from './fixtures-override';
import { MEETING_FORM } from './fixtures-records';
import { CONTACTS_EMPTY, CONTACTS_IN_CARE } from './fixtures-contacts';
import {
  ADOPTION_DISCLOSURE_FORM,
  ADOPTION_PLACED,
  ADOPTION_STEPPER,
  guardianshipRoutes,
} from './fixtures-adoption';
import { PLACEMENT_MATCHES, PLACEMENT_NEEDS_FORM } from './fixtures-matching';
import { PERMANENCY_REVIEW_FORM } from './fixtures-review';
import { PLACEMENT_PLAN_FORM, PLACEMENT_PLANS } from './fixtures-placement-plan';
import { KIN_CASE, KIN_PROGRAM, NO_PROGRAM_CHANGE } from './fixtures-kinship';
import { PADS_FORM, POSC_FORM, SAFE_CARE_MOCKS, SAFE_CARE_PLANS, SEN_CASE } from './fixtures-sen';
import {
  APPROVALS,
  APPROVAL_HISTORY,
  CASE,
  PERSONS,
  QUEUE,
  REPORT_DRAFT,
  REPORT_PENDING,
  SAFETY_FORM,
} from './fixtures-cps-ir';
import {
  AR_CASE,
  AR_SUMMARY_FORM,
  RETENTION_DUE,
  RETENTION_HELD,
  ROH_CASE,
  ROH_CLOSURE_FORM,
} from './fixtures-cps-ar';
import {
  CANDIDACY_FORM,
  CLOSURE_FORM,
  SERVICE_CASE_NEW,
  SERVICE_CASE_OPEN,
  SERVICE_CASE_ROWS,
  PROGRAM_ASSIGNMENT_SETTINGS,
} from './fixtures-casework';
import { SERVICE_PLAN_ROUTES } from './fixtures-service-plan';
import { FINDINGS_ROUTES } from './fixtures-findings';
import {
  IR_DETAILS_FORM,
  IR_REQUEST_DRAFT,
  IR_REQUEST_PENDING,
  ROA_DETAILS_FORM,
  ROA_DRAFT,
  ROA_PENDING,
} from './fixtures-info-referral';
import { courtView } from './fixtures-court';
import { PAYMENT_RUN, SUBSIDY_RUN_SEP, VALIDATIONS } from './fixtures-finance';
import { ANCILLARY, ANCILLARY_RUN, PURCHASES, VENDOR_RUN, RECEIVABLES } from './fixtures-purchases';
import { PAYABLES_ROUTES } from './fixtures-payables';
import { HISTORY_ROUTES } from './fixtures-history';
import { FINANCE_APPROVERS } from './fixtures-finance-controls';
import { RECEIVABLE_ACCOUNT_MOCKS } from './fixtures-receivable-accounts';
import { CASE_DOCUMENTS, ESIGN_CERTIFICATE, ESIGN_VIEW } from './fixtures-esign';
import { ACTIVE_VENDOR, RETIRED_REASONS, VENDOR_PROVIDERS, VENDORS } from './fixtures-vendors';
import { ICPC_ADMIN_LIST, ICPC_INCOMING, ICPC_SUPERVISORS, ICPC_VIEW } from './fixtures-icpc';
import { CREDIT_ALL, CREDIT_CASE_VIEW } from './fixtures-credit';
import {
  QA_CASE_REVIEWS,
  QA_CYCLE,
  QA_CYCLES,
  QA_MINE,
  QA_RESULTS,
  QA_REVIEW,
  QA_REVIEW_SUBMITTED,
  QA_REVIEWERS,
} from './fixtures-qa';
import { SDM_FORM } from './fixtures-sdm';
import { AFCARS_RUN, AFCARS_RUNS } from './fixtures-afcars';
import { NYTD_MOCKS } from './fixtures-nytd';
import { INTERFACE_MOCKS } from './fixtures-interfaces';
import { ICWA_VIEW, ICWA_ROUTES, ICWA_EARLY_NOTICES, ICWA_TRANSFERS } from './fixtures-icwa';
import { IVE_EXTENDED_VIEW, IVE_ROW, IVE_VIEW, IVE_WORKSHEET_FORM } from './fixtures-ive';
import { CALCULATOR_ROUTES } from './fixtures-calculators';
import { PERSON_PROFILE, PERSON_RECORD_MOCKS } from './fixtures-person';
import { PERMANENCY_PLAN, PROVIDERS, SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** Synthetic API responses for hermetic UI tests (no backend, no identity provider). */
import { SESSION } from './fixtures-session';
import { NOTIFICATION_PAGE, NOTIFICATION_PREFERENCES } from './fixtures-notifications';
import { PACKAGES } from './fixtures-packages';
export { PACKAGES, SESSION };

/** CPS-IR endpoints served from synthetic fixtures (GET only; commands are covered by the API tests). */
function cpsIr(path: string): unknown {
  const program = /^\/casework\/cases\/([^/]+)\/program$/.exec(path);
  if (program) return program[1] === KIN_CASE.id ? KIN_PROGRAM : NO_PROGRAM_CHANGE;
  const code = /^\/config\/code-tables\/([^/]+)\/values$/.exec(path);
  if (code) return CODE_SOURCES.map((t) => t[code[1] ?? '']).find((v) => v !== undefined) ?? [];
  const fixed: Record<string, unknown> = {
    '/work/queue': QUEUE,
    '/notifications': NOTIFICATION_PAGE, // Increment 162: the bell's count and panel.
    '/notifications/unread-count': { unread: NOTIFICATION_PAGE.unread },
    '/notifications/preferences': NOTIFICATION_PREFERENCES,
    '/work/approvals': APPROVALS,
    '/work/approvals/history': APPROVAL_HISTORY,
    '/work/forms/cps-ir.safety-assessment': SAFETY_FORM,
    '/work/forms/contacts.meeting': MEETING_FORM,
    '/work/forms/contacts.consult-review': MEETING_FORM,
    '/work/forms/contacts.visitation-log': MEETING_FORM,
    '/work/forms/cps-ir.risk-assessment': SAFETY_FORM,
    '/work/forms/cps-ar.summary': AR_SUMMARY_FORM,
    '/work/forms/cps-roh.closure': ROH_CLOSURE_FORM,
    '/work/forms/info-referral.details': IR_DETAILS_FORM,
    '/work/forms/cps-ir.sdm-screening': SDM_FORM,
    '/work/forms/casework.candidacy': CANDIDACY_FORM,
    '/work/forms/casework.closure': CLOSURE_FORM,
    '/work/forms/casework.pads': PADS_FORM,
    '/work/forms/casework.plan-of-safe-care': POSC_FORM,
    [`/casework/cases/${SEN_CASE.id}`]: SEN_CASE,
    [`/casework/cases/${KIN_CASE.id}`]: KIN_CASE,
    [`/casework/cases/${SERVICE_CASE_IN_CARE.id}/adoptions`]: [ADOPTION_PLACED],
    ...guardianshipRoutes(SERVICE_CASE_IN_CARE.id), // Increment 268: list, steps and rail.
    // Increment 280: the adoption planning page.
    [`/casework/adoptions/${ADOPTION_PLACED.id}/stepper`]: ADOPTION_STEPPER,
    '/work/forms/casework.adoption-disclosure': ADOPTION_DISCLOSURE_FORM,
    // Increment 178: the CJAMS forms render with the same synthetic form.
    '/work/forms/casework.adoption-planning': ADOPTION_DISCLOSURE_FORM,
    '/work/forms/casework.gap-application': ADOPTION_DISCLOSURE_FORM,
    '/work/forms/casework.gap-disclosure': ADOPTION_DISCLOSURE_FORM,
    '/work/forms/casework.permanency-questions': ADOPTION_DISCLOSURE_FORM,
    '/work/forms/casework.placement-needs': PLACEMENT_NEEDS_FORM,
    '/work/forms/casework.permanency-review': PERMANENCY_REVIEW_FORM,
    '/work/forms/casework.placement-plan': PLACEMENT_PLAN_FORM,
    [`/casework/removals/${SERVICE_CASE_IN_CARE.removals[0]!.id}/placement-plans`]: PLACEMENT_PLANS,
    [`/casework/removals/${SERVICE_CASE_IN_CARE.removals[0]!.id}/placement-matches`]: PLACEMENT_MATCHES,
    [`/casework/cases/${SERVICE_CASE_IN_CARE.id}/contacts`]: CONTACTS_IN_CARE,
    [`/casework/cases/${SERVICE_CASE_OPEN.id}/contacts`]: CONTACTS_EMPTY,
    [`/casework/cases/${SEN_CASE.id}/safe-care-plans`]: SAFE_CARE_PLANS,
    ...SAFE_CARE_MOCKS,
    '/casework/cases': SERVICE_CASE_ROWS,
    [`/casework/cases/${SERVICE_CASE_OPEN.id}`]: SERVICE_CASE_OPEN,
    ...SERVICE_PLAN_ROUTES, // Increment 151.
    ...CALCULATOR_ROUTES, // Increment 160.
    ...FINDINGS_ROUTES, // Increment 153.
    [`/casework/cases/${SERVICE_CASE_NEW.id}`]: SERVICE_CASE_NEW,
    [`/casework/cases/${SERVICE_CASE_IN_CARE.id}`]: SERVICE_CASE_IN_CARE,
    '/provider/providers': PROVIDERS,
    '/eligibility/determinations': [IVE_ROW],
    '/finance/validations': VALIDATIONS,
    [`/icwa/children/${PERSONS.child.id}`]: ICWA_VIEW,
    [`/icwa/children/${PERSONS.child.id}/transfers`]: ICWA_TRANSFERS,
    ...ICWA_ROUTES, // Increments 79 (disclosures, 25 CFR 23.141) and 179.
    [`/icwa/children/${PERSONS.child.id}/early-notices`]: ICWA_EARLY_NOTICES,
    '/finance/runs': [PAYMENT_RUN, SUBSIDY_RUN_SEP, VENDOR_RUN],
    [`/finance/runs/${VENDOR_RUN.id}`]: VENDOR_RUN,
    ...PAYABLES_ROUTES, // Increment 186.
    ...HISTORY_ROUTES, // Increment 187.
    '/finance/receivables': RECEIVABLES,
    '/finance/approvers': FINANCE_APPROVERS,
    ...RECEIVABLE_ACCOUNT_MOCKS,
    '/finance/vendors': [...VENDORS, ACTIVE_VENDOR],
    '/finance/vendors/providers': VENDOR_PROVIDERS,
    '/reporting/afcars/retired-reasons': RETIRED_REASONS,
    '/documents': CASE_DOCUMENTS,
    [`/esign/cases/${SERVICE_CASE_IN_CARE.id}/envelopes`]: ESIGN_VIEW,
    [`/esign/envelopes/${ESIGN_CERTIFICATE.envelopeId}/certificate`]: ESIGN_CERTIFICATE,
    [`/icpc/cases/${SERVICE_CASE_IN_CARE.id}/requests`]: ICPC_VIEW,
    '/icpc/requests': ICPC_ADMIN_LIST,
    '/icpc/incoming': ICPC_INCOMING,
    '/icpc/incoming/supervisors': ICPC_SUPERVISORS,
    [`/casework/cases/${SERVICE_CASE_IN_CARE.id}/credit-checks`]: CREDIT_CASE_VIEW,
    '/casework/credit-checks': CREDIT_ALL,
    '/reporting/qa/cycles': QA_CYCLES,
    [`/reporting/qa/cycles/${QA_CYCLE.id}`]: QA_CYCLE,
    '/reporting/qa/reviews/mine': QA_MINE,
    [`/reporting/qa/cases/${SERVICE_CASE_OPEN.id}/reviews`]: QA_CASE_REVIEWS,
    '/reporting/qa/reviewers': QA_REVIEWERS,
    [`/reporting/qa/cycles/${QA_CYCLE.id}/results`]: QA_RESULTS,
    [`/reporting/qa/reviews/${QA_REVIEW.id}`]: QA_REVIEW,
    [`/reporting/qa/reviews/${QA_REVIEW_SUBMITTED.id}`]: QA_REVIEW_SUBMITTED,
    [`/finance/runs/${ANCILLARY_RUN.id}`]: ANCILLARY_RUN,
    [`/finance/cases/${SERVICE_CASE_IN_CARE.id}/ancillary-payments`]: ANCILLARY,
    [`/finance/cases/${SERVICE_CASE_IN_CARE.id}/summary`]: {
      id: SERVICE_CASE_IN_CARE.id,
      caseNumber: SERVICE_CASE_IN_CARE.caseNumber,
      status: SERVICE_CASE_IN_CARE.status,
      members: SERVICE_CASE_IN_CARE.members,
      hasExpenses: true,
      hasPurchases: true,
    },
    [`/finance/runs/${SUBSIDY_RUN_SEP.id}`]: SUBSIDY_RUN_SEP,
    ...NYTD_MOCKS,
    ...INTERFACE_MOCKS,
    '/reporting/afcars/runs': AFCARS_RUNS,
    [`/reporting/afcars/runs/${AFCARS_RUN.id}`]: AFCARS_RUN,
    [`/reporting/afcars/runs/${AFCARS_RUN.id}/xml`]: {
      fileName: 'AFCARS_OOH_27_202609.xml',
      xml: '<acf:data xmlns:acf="http://www.acf.hhs.gov"></acf:data>',
      problems: [{ recordNumber: 'SYN0000000000000001', tag: 'E46_support_assistance', message: 'required' }],
    },
    [`/finance/cases/${SERVICE_CASE_IN_CARE.id}/purchase-authorizations`]: PURCHASES,
    [`/finance/runs/${PAYMENT_RUN.id}`]: PAYMENT_RUN,
    [`/eligibility/determinations/${IVE_ROW.id}`]: IVE_VIEW,
    [`/eligibility/determinations/${IVE_EXTENDED_VIEW.id}`]: IVE_EXTENDED_VIEW,
    '/work/forms/ive.worksheet': IVE_WORKSHEET_FORM,
    [`/casework/cases/${SERVICE_CASE_IN_CARE.id}/permanency`]: [PERMANENCY_PLAN],
    [`/casework/cases/${SERVICE_CASE_OPEN.id}/permanency`]: [],
    [`/casework/cases/${SERVICE_CASE_NEW.id}/permanency`]: [],
    [`/court/cases/${SERVICE_CASE_IN_CARE.id}`]: courtView(SERVICE_CASE_IN_CARE.id, true),
    [`/court/cases/${SERVICE_CASE_OPEN.id}`]: courtView(SERVICE_CASE_OPEN.id, false),
    [`/court/cases/${SERVICE_CASE_NEW.id}`]: courtView(SERVICE_CASE_NEW.id, false),
    [`/persons/${PERSON_PROFILE.id}/profile`]: PERSON_PROFILE,
    ...PERSON_RECORD_MOCKS,
    '/work/forms/roa-cps.details': ROA_DETAILS_FORM,
    [`/intake/reports/${ROA_DRAFT.id}`]: ROA_DRAFT,
    [`/intake/reports/${ROA_PENDING.id}`]: ROA_PENDING,
    [`/intake/reports/${IR_REQUEST_DRAFT.id}`]: IR_REQUEST_DRAFT,
    [`/intake/reports/${IR_REQUEST_PENDING.id}`]: IR_REQUEST_PENDING,
    '/users': [{ id: 'syn-user-0001', displayName: 'SYN Case Worker' }],
    // Increment 88: program assignments (CJAMS), the same list for any record in the mocks.
    '/person/program-assignments': [
      {
        id: 'syn-pa-1',
        personId: PERSONS.child.id,
        givenName: 'Avery',
        familyName: 'Testcase',
        programArea: 'child-protection',
        subProgramArea: 'cps-ir',
        startOn: '2026-10-06',
        endOn: null,
        endReason: null,
        ifpsAtRisk: false,
        active: true,
      },
    ],
    '/person/program-assignments/settings': PROGRAM_ASSIGNMENT_SETTINGS,
    '/investigation/cases/assignees': [
      {
        id: 'syn-user-0001',
        displayName: 'SYN Case Worker',
        role: 'Caseworker',
        caseload: 4,
        unit: 'SYN CPS Team 1',
      },
      { id: 'syn-user-0002', displayName: 'SYN Case Supervisor', role: 'Supervisor', caseload: 1 },
    ],
    // Increment 111: state, region, county and teams; the staff in them.
    '/org-units': [
      { id: 'syn-ou-1', parentId: null, level: 'state', name: 'SYN State' },
      { id: 'syn-ou-2', parentId: 'syn-ou-1', level: 'region', name: 'SYN Central Region' },
      { id: 'syn-ou-3', parentId: 'syn-ou-2', level: 'county', name: 'Demo County' },
      { id: 'syn-ou-4', parentId: 'syn-ou-3', level: 'unit', name: 'SYN CPS Team 1' },
    ],
    // Increment 133: the agency's levels (the product default).
    '/org-levels': [
      { key: 'state', label: 'State', rank: 1, isAnchor: false, ownsCases: false },
      { key: 'region', label: 'Region', rank: 2, isAnchor: false, ownsCases: false },
      { key: 'county', label: 'County', rank: 3, isAnchor: true, ownsCases: false },
      { key: 'office', label: 'Office', rank: 4, isAnchor: false, ownsCases: false },
      { key: 'unit', label: 'Team (unit)', rank: 5, isAnchor: false, ownsCases: true },
    ],
    '/users/staff': [
      {
        id: 'syn-user-0001',
        displayName: 'SYN Case Worker',
        homeUnitId: 'syn-ou-4',
        roles: ['Caseworker'],
        // Increment 222: the work phone (synthetic 555-01xx).
        phone: '555-555-0105',
        phoneExtension: '12',
        version: 3,
      },
      {
        id: 'syn-user-0002',
        displayName: 'SYN Case Supervisor',
        homeUnitId: null,
        roles: ['Case supervisor'],
      },
    ],
    '/casework/assignees': [{ id: 'syn-user-0001', displayName: 'SYN Case Worker', caseload: 2 }],
    '/persons/search': [{ ...PERSONS.child, score: 92 }],
    [`/intake/reports/${REPORT_DRAFT.id}`]: REPORT_DRAFT,
    [`/intake/reports/${REPORT_PENDING.id}`]: REPORT_PENDING,
    [`/intake/reports/${REPORT_PENDING.id}/history-clearance`]: {
      persons: [
        {
          personId: PERSONS.child.id,
          name: 'Avery Testcase',
          reports: [
            {
              reportNumber: 'IR-25-00009',
              receivedAt: '2025-03-01T15:00:00Z',
              purpose: 'cps',
              roles: ['alleged-victim'],
              decision: 'screen-in',
              pathway: 'ir',
              caseNumber: 'CPS-25-00004',
              disposition: null,
              findings: [{ type: 'neglect', as: 'victim', finding: 'indicated' }],
            },
          ],
        },
      ],
    },
    [`/investigation/cases/${CASE.id}`]: CASE,
    [`/investigation/cases/${CASE_OVERDUE.id}`]: CASE_OVERDUE,
    [`/investigation/cases/${CASE_COMPLETED.id}`]: CASE_COMPLETED,
    [`/intake/reports/${REPORT_SCREENED_OUT.id}`]: REPORT_SCREENED_OUT,
    [`/investigation/cases/${AR_CASE.id}`]: AR_CASE,
    [`/investigation/cases/${ROH_CASE.id}`]: ROH_CASE,
    [`/investigation/cases/${RETENTION_DUE.id}`]: RETENTION_DUE,
    [`/investigation/cases/${RETENTION_HELD.id}`]: RETENTION_HELD,
    '/investigation/expungement-review': [RETENTION_DUE, RETENTION_HELD].map((c) => ({
      id: c.id,
      caseNumber: c.caseNumber,
      disposition: c.disposition,
      ...c.retention,
    })),
    '/intake/reports': [REPORT_DRAFT, REPORT_PENDING],
    '/investigation/cases': [
      {
        id: CASE.id,
        caseNumber: CASE.caseNumber,
        pathway: 'ir',
        caseLabel: 'Investigation',
        status: 'open',
        disposition: null,
        worker: 'SYN Case Worker',
        supervisor: 'SYN Case Supervisor',
        startedAt: CASE.startedAt,
        focus: 'Avery T.',
        nextDue: { label: CASE.timers[1]?.label, dueAt: CASE.timers[1]?.dueAt },
      },
      {
        id: AR_CASE.id,
        caseNumber: AR_CASE.caseNumber,
        pathway: 'ar',
        caseLabel: 'Family assessment',
        status: 'open',
        disposition: null,
        worker: 'SYN Case Worker',
        supervisor: 'SYN Case Supervisor',
        startedAt: AR_CASE.startedAt,
        focus: 'Rowan A.',
        nextDue: null,
      },
    ],
  };
  return path in fixed ? fixed[path] : undefined;
}

/** Increment 223: a minimal one-page PDF (synthetic; no content). */
const SYNTHETIC_PDF = Buffer.from(
  [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj',
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n'),
);

type Overrides = Partial<Record<'packages', { status: number; body: unknown }>>;

export async function mockApi(page: Page, overrides: Overrides = {}): Promise<void> {
  await page.route('**/api/v1/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/platform/session') return route.fulfill({ json: SESSION });
    // Increment 223: the assessment PDF on either case, a small synthetic PDF as an attachment.
    if (/^\/(investigation\/cases\/[^/]+|casework)\/assessments\/[^/]+\/pdf$/.test(path)) {
      return route.fulfill({
        body: SYNTHETIC_PDF,
        contentType: 'application/pdf',
        headers: {
          'content-disposition': 'attachment; filename="SYN-assessment.pdf"',
          'cache-control': 'no-store',
        },
      });
    }
    const cps = cpsIr(path);
    if (cps !== undefined) return route.fulfill({ json: cps });
    if (path === '/config/change-packages') {
      const o = overrides.packages;
      return o ? route.fulfill({ status: o.status, json: o.body }) : route.fulfill({ json: PACKAGES });
    }
    const command = /^\/config\/change-packages\/([^/]+)\/transitions\/([a-z]+)$/.exec(path);
    const target = PACKAGES.find((p) => p.id === command?.[1]);
    if (target && route.request().method() === 'POST') {
      if (route.request().headers()['if-match'] !== String(target.version)) {
        return route.fulfill({
          status: 409,
          json: { code: 'VERSION_CONFLICT', message: 'Stale', details: [], correlationId: 'synthetic-409' },
        });
      }
      return route.fulfill({
        status: 201,
        json: { ...target, version: target.version + 1, status: 'approved', availableActions: ['promote'] },
      });
    }
    const match = /^\/config\/change-packages\/([^/]+)$/.exec(path);
    const pkg = PACKAGES.find((p) => p.id === match?.[1]);
    if (pkg) return route.fulfill({ json: pkg });
    const personCard = personCardMock(path); // increment 213
    if (personCard !== undefined) return route.fulfill({ json: personCard });
    // Increment 229: no health passport recorded on any mocked case.
    if (/^\/casework\/cases\/[^/]+\/health-passports$/.test(path)) return route.fulfill({ json: [] });
    // Increment 266: every mocked placement's Exit form options.
    if (EXIT_OPTIONS_PATH.test(path)) return route.fulfill({ json: EXIT_OPTIONS });
    return route.fulfill({
      status: 404,
      json: { code: 'NOT_FOUND', message: 'Not found', details: [], correlationId: 'synthetic-0001' },
    });
  });
}
