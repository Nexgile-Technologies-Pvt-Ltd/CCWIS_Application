import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { ROH_CASE_CONFIG_ROWS } from './roh-case-config.js';

/**
 * Request for Services and the in-home service case (workflow 8, model2.json flow `rfs`, FD 03) as
 * product defaults. An RFS intake is approved by a supervisor and opens a service case "to be
 * assigned"; the supervisor assigns a family worker; the worker builds a versioned service plan
 * (goals, objectives, actions, candidacy) that the supervisor approves; closure needs the closure
 * record and supervisor approval. Child removal, case plan, YTP and purchase authorisation belong to
 * later wave B and D workflows.
 */
export const RFS_REPORT: WorkflowDefinition = {
  key: 'rfs.report',
  // v2 (increment 148, CJAMS Narrative tab): the History Clearance Information where the purpose
  // requires it (intake.purpose-fields: request for services).
  version: 2,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'pending-approval', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned to intake worker' },
    { key: 'screened-in', label: 'Approved: service case opened', terminal: true },
    { key: 'screened-out', label: 'Not approved', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'pending-approval',
      roles: ['intake.report.use'],
      guards: [
        'has-person',
        'narrative-recorded',
        'history-clearance-recorded',
        'details-recorded',
        'delay-reason-when-late',
      ],
    },
    {
      action: 'screen-in',
      from: ['pending-approval'],
      to: 'screened-in',
      approval: { approverRoles: ['intake.report.decide'] },
    },
    {
      action: 'screen-out',
      from: ['pending-approval'],
      to: 'screened-out',
      approval: { approverRoles: ['intake.report.decide'] },
    },
    { action: 'return', from: ['pending-approval'], to: 'returned', roles: ['intake.report.decide'] },
  ],
};

export const SERVICE_CASE: WorkflowDefinition = {
  key: 'rfs.service-case',
  // v5 (increment 93, CJAMS closure checklist): everyone confirmed and every service log complete
  // (casework.closure-settings switches each).
  // v6 (increment 121, CJAMS closure checklist items 1 and 2): no open custody with the agency and
  // no assessment waiting for approval.
  // v7 (increment 156, CJAMS Decision tab): the case reads "Open" while the supervisor reviews the
  // closure (v3 45m36s: "Open/Inprogress" after the request); the request shows as a decision row
  // with approval status "Review".
  // v8 (increment 175): relationships-recorded (casework.closure-settings, off by default).
  version: 8,
  initial: 'to-be-assigned',
  states: [
    { key: 'to-be-assigned', label: 'To be assigned' },
    { key: 'open', label: 'Open' },
    { key: 'closure-requested', label: 'Open' },
    { key: 'closed', label: 'Closed' },
    { key: 'cancelled', label: 'Cancelled (intake overridden)', terminal: true },
  ],
  transitions: [
    // A family worker is mandatory before casework starts (FD 03, Case Assignment).
    { action: 'assign', from: ['to-be-assigned', 'open'], to: 'open', roles: ['casework.case.assign'] },
    {
      action: 'request-closure',
      from: ['open'],
      to: 'closure-requested',
      roles: ['casework.case.use'],
      // Increment 8: a case cannot close while a child is in out-of-home care.
      // Increment 17: the Plan of Safe Care where the case type needs one.
      guards: [
        'plan-approved',
        'no-plan-pending',
        'no-child-in-care',
        'safe-care-plan-approved',
        'closure-recorded',
        'persons-confirmed',
        'service-logs-complete',
        'no-open-custody',
        'assessments-decided',
        'relationships-recorded',
      ],
    },
    {
      action: 'approve-closure',
      from: ['closure-requested'],
      to: 'closed',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'reject-closure', from: ['closure-requested'], to: 'open', roles: ['casework.case.approve'] },
    // Reopen on new information; a family worker must be assigned again (FD 03, Case Closure).
    { action: 'reopen', from: ['closed'], to: 'to-be-assigned', roles: ['casework.case.assign'] },
    { action: 'cancel', from: ['to-be-assigned', 'open'], to: 'cancelled', roles: ['intake.report.decide'] },
    // v4 (increment 74, Q62-1): a courtesy-supervision case closes with its incoming ICPC request.
    {
      action: 'close-with-reference',
      from: ['to-be-assigned', 'open', 'closure-requested'],
      to: 'closed',
      roles: ['icpc.request.use', 'icpc.request.approve'],
    },
  ],
};

/** One service plan version: drafted, submitted, approved or returned (event SPLAN, FD 03). */
export const SERVICE_PLAN: WorkflowDefinition = {
  key: 'rfs.service-plan',
  // v2 (increment 123, CJAMS): every child on the case needs a candidacy determination.
  version: 2,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'approved', label: 'Approved', terminal: true },
    { key: 'returned', label: 'Returned for changes' },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['has-goal-objective-action', 'children-candidacy-recorded'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

/** What an RFS records on the intake (FD 03: RFS type, the services asked for, legal basis). */
export const RFS_DETAILS: FormDefinition = {
  key: 'rfs.details',
  // v2 (increment 87, CJAMS): several request types at once; In-home services opens its sub-types.
  // v3 (increment 148): "Basis for services" and "Services the family asks for" are optional: the
  // CJAMS request-for-services intake has neither field (video 3).
  version: 3,
  sections: [
    {
      key: 'request',
      label: 'The request',
      fields: [
        {
          key: 'rfsTypes',
          label: 'Type of request',
          type: 'multiselect',
          required: true,
          codeTable: 'rfs-type',
        },
        {
          key: 'inHomeSubtypes',
          label: 'In-home services sub-type',
          type: 'multiselect',
          required: true,
          codeTable: 'in-home-subtype',
          visibleWhen: { field: 'rfsTypes', includes: 'in-home-services' },
        },
        {
          key: 'basis',
          label: 'Basis for services',
          type: 'select',
          codeTable: 'service-basis',
        },
        {
          key: 'servicesRequested',
          label: 'Services the family asks for or needs',
          type: 'textarea',
        },
      ],
    },
  ],
};

/**
 * Candidacy determination for each plan version (FD 03): whether the child is a candidate for foster
 * care and the evidence-based practice used. Criteria follow the federal prevention-services
 * categories; agencies load their own determination form.
 */
export const CANDIDACY: FormDefinition = {
  key: 'casework.candidacy',
  version: 1,
  sections: [
    {
      key: 'candidacy',
      label: 'Candidacy determination',
      fields: [
        { key: 'candidate', label: 'The child is a candidate for foster care', type: 'checkbox' },
        {
          key: 'criterion',
          label: 'Main criterion',
          type: 'select',
          required: true,
          codeTable: 'candidacy-criterion',
        },
        { key: 'practice', label: 'Evidence-based practice used', type: 'select', codeTable: 'ebp-category' },
        { key: 'rationale', label: 'Why', type: 'textarea', required: true },
      ],
    },
  ],
};

/** Closure record checked before a closure request (FD 03, "case closure history checklist"). */
export const SERVICE_CLOSURE: FormDefinition = {
  key: 'casework.closure',
  version: 1,
  sections: [
    {
      key: 'closure',
      label: 'Closing the case',
      fields: [
        {
          key: 'reason',
          label: 'Reason for closing',
          type: 'select',
          required: true,
          codeTable: 'service-closure-reason',
        },
        { key: 'goalsMet', label: 'The service plan goals were met', type: 'checkbox' },
        { key: 'summary', label: 'What changed for the family', type: 'textarea', required: true },
      ],
    },
  ],
};

/** The in-home services case configuration (also the out-of-state ROA case, increment 190). */
const IN_HOME_CONFIG = {
  workflowKey: 'rfs.service-case',
  caseLabel: 'In-home services case',
  programArea: 'in-home-services',
  subProgramArea: 'family-preservation',
  planWorkflow: 'rfs.service-plan',
  candidacyForm: 'casework.candidacy',
  closureForm: 'casework.closure',
  serviceTimer: 'cihs-duration',
  serviceTimerLabel: 'In-home services period ends',
  safeCarePlan: false,
  // Increment 151: CJAMS offers the Plan Of Safe Care (POSC) on the in-home case (v3 28m22s).
  tabs: 'relationships,contacts,plan,safe-care,agreement,services,assessments,purchases,removal,permanency,adoption,guardianship,expenses,court,icwa,icpc,credit,signatures,closure',
} as const;

/**
 * Which service-case workflow, programme and forms a service case uses, by case type (PR5). Program
 * Area and Sub Area are set by configuration and not editable on assignment (FD 03).
 */
export const SERVICE_CASE_CONFIG: DecisionTable = {
  key: 'casework.case-config',
  // v13 (increment 62, Q50-1): the ICPC courtesy-supervision case; v14 (increment 70) documents
  // and signatures on every case type; v15 (increment 93) the CJAMS service agreement and service log tabs; v16
  // (increment 96) the Assessments tab on in-home cases; v17 (increment 125) the CJAMS Relationship tab.
  // v18 (increment 174): the risk-of-harm service cases (roh, roh-sen) and responseTimer.
  // v19 (increment 175, CJAMS Kinship Navigator document): programEditable, false for kinship (the
  // Program Area and Sub Area come from the intake and are not editable on assignment).
  // v20 (increment 183, ROH-25): the case-level SDM and Social History tabs on roh and roh-sen.
  // v21 (increment 190): ROA-39, the out-of-state ROA case (roa-oos: the in-home case with its own
  // CJAMS three-item closure checklist); KIN-41, openDecision, the "Decision" of the header's
  // "Status / Decision" while the case is open (kinship: "Accepted", Kinship suite r35; else
  // "In progress").
  // v22 (increment 284, ADP4-36…4-39): the adoption case's tabs as the video's (assessments, services,
  // agreement documents, payments, court).
  // v23 (increment 285, ADR-014): the retired Assistance tab leaves every case type; the adoption
  // case lists the subsidy Payments tab itself.
  version: 23,
  hitPolicy: 'UNIQUE',
  inputs: ['caseType'],
  outputs: [
    'workflowKey',
    'caseLabel',
    'programArea',
    'subProgramArea',
    'planWorkflow',
    'candidacyForm',
    'closureForm',
    'serviceTimer',
    'serviceTimerLabel',
    'safeCarePlan',
    // v5 (increment 25, Q19-2): the tabs the service case page shows for each case type; v6
    // (increment 30) added the assistance agreements tab, retired in v23 (increment 285, ADR-014).
    'tabs',
    'responseTimer',
    'programEditable',
    'openDecision',
  ],
  rules: [
    ...ROH_CASE_CONFIG_ROWS,
    { id: 'in-home', when: [{ eq: 'in-home' }], then: IN_HOME_CONFIG },
    // Increment 190 (ROA-39): an approved ROA-CPS from another state (intake.case-routing).
    {
      id: 'roa-oos',
      when: [{ eq: 'roa-oos' }],
      then: { ...IN_HOME_CONFIG, caseLabel: 'ROA-CPS out-of-state service case' },
    },
    // Increment 8 (Q8-2): the ongoing case an approved investigation connection opens; removals live here.
    {
      id: 'child-protection',
      when: [{ eq: 'child-protection' }],
      then: {
        workflowKey: 'rfs.service-case',
        caseLabel: 'Child protection case',
        programArea: 'child-protection',
        subProgramArea: 'ongoing-cps',
        planWorkflow: 'rfs.service-plan',
        candidacyForm: 'casework.candidacy',
        closureForm: 'casework.closure',
        // No time limit on an ongoing child-protection case.
        serviceTimer: '',
        serviceTimerLabel: '',
        safeCarePlan: false,
        tabs: 'relationships,contacts,plan,agreement,services,assessments,purchases,removal,permanency,adoption,guardianship,expenses,court,icwa,icpc,credit,signatures,closure',
      },
    },
    // Increment 17: a substance-exposed newborn case needs an approved Plan of Safe Care to close.
    {
      id: 'sen',
      when: [{ eq: 'sen' }],
      then: {
        workflowKey: 'rfs.service-case',
        caseLabel: 'Substance-exposed newborn case',
        programArea: 'child-protection',
        subProgramArea: 'sen',
        planWorkflow: 'rfs.service-plan',
        candidacyForm: 'casework.candidacy',
        closureForm: 'casework.closure',
        serviceTimer: '',
        serviceTimerLabel: '',
        safeCarePlan: true,
        tabs: 'relationships,contacts,plan,safe-care,removal,court,icwa,signatures,closure',
      },
    },
    // Increment 19: kinship navigation; the sub-program (formal, informal, none) comes from the intake.
    {
      id: 'kin',
      when: [{ eq: 'kin' }],
      then: {
        workflowKey: 'rfs.service-case',
        caseLabel: 'Kinship navigation case',
        programArea: 'kinship-navigation',
        subProgramArea: 'none',
        planWorkflow: 'kin.service-plan',
        programEditable: false,
        candidacyForm: '',
        closureForm: 'casework.closure',
        serviceTimer: '',
        serviceTimerLabel: '',
        safeCarePlan: false,
        tabs: 'relationships,contacts,plan,signatures,closure',
        openDecision: 'Accepted',
      },
    },
    // Increment 29 (FD 07 §18): the confidential adoption case opened when the link is broken.
    {
      id: 'adoption',
      when: [{ eq: 'adoption' }],
      then: {
        workflowKey: 'rfs.service-case',
        caseLabel: 'Adoption case',
        programArea: 'adoption',
        subProgramArea: 'post-adoption',
        planWorkflow: 'rfs.service-plan',
        candidacyForm: '',
        closureForm: 'casework.closure',
        serviceTimer: '',
        serviceTimerLabel: '',
        safeCarePlan: false,
        // v23 (increment 285, ADR-014): the retired Assistance tab is gone; Payments stays.
        tabs: 'relationships,contacts,assessments,plan,services,agreement-documents,payments,court,signatures,closure',
      },
    },
    // Increment 62 (Q50-1): another state's child placed here under ICPC; this agency supervises.
    {
      id: 'courtesy-supervision',
      when: [{ eq: 'courtesy-supervision' }],
      then: {
        workflowKey: 'rfs.service-case',
        caseLabel: 'ICPC courtesy supervision case',
        programArea: 'icpc-courtesy',
        subProgramArea: 'icpc-incoming',
        planWorkflow: 'rfs.service-plan',
        candidacyForm: '',
        closureForm: 'casework.closure',
        serviceTimer: '',
        serviceTimerLabel: '',
        safeCarePlan: false,
        tabs: 'relationships,contacts,plan,signatures,closure',
      },
    },
  ],
};

/** Durations of the service-case timers, in hours (model2.json `rfs` timers). */
export const SERVICE_CASE_TIMERS: DecisionTable = {
  key: 'casework.timer-durations',
  // v7 (increment 93): the service agreement approval.
  // v8 (increment 189, ADP-6): the adoption matching review in working days.
  version: 8,
  hitPolicy: 'UNIQUE',
  inputs: ['timer'],
  outputs: ['hours', 'workingDays'],
  rules: [
    // Consolidated in-home services are typically limited to six months (FD 03).
    { id: 'cihs', when: [{ eq: 'cihs-duration' }], then: { hours: 4380 } },
    { id: 'plan-approval', when: [{ eq: 'service-plan-approval' }], then: { hours: 48 } },
    { id: 'closure-approval', when: [{ eq: 'closure-approval' }], then: { hours: 48 } },
    { id: 'agreement-approval', when: [{ eq: 'agreement-approval' }], then: { hours: 48 } },
    { id: 'removal-approval', when: [{ eq: 'removal-approval' }], then: { hours: 24 } },
    { id: 'placement-approval', when: [{ eq: 'placement-approval' }], then: { hours: 24 } },
    { id: 'exit-approval', when: [{ eq: 'exit-approval' }], then: { hours: 48 } },
    // Increment 12: permanency plan approval and the 180-day review (FD 15; reference Q328).
    { id: 'permanency-approval', when: [{ eq: 'permanency-plan-approval' }], then: { hours: 48 } },
    { id: 'permanency-review', when: [{ eq: 'permanency-review' }], then: { hours: 4320 } },
    // Increment 18: the author may correct a contact for 24 hours; later corrections are addenda.
    { id: 'contact-edit', when: [{ eq: 'contact-edit-window' }], then: { hours: 24 } },
    // Increment 20: a case plan within 60 days of the child's removal (45 CFR 1356.21(g)(2)).
    { id: 'case-plan', when: [{ eq: 'case-plan-due' }], then: { hours: 1440 } },
    // Increment 21: the matching review within 15 working days of the adoption plan (FD 07 §2).
    // Increment 189 (ADP-6): counted in working days of the agency's calendar; the court's change of
    // the plan to adoption starts it (court.timer-durations), this row when the adoption starts first.
    {
      id: 'adoption-matching',
      when: [{ eq: 'adoption-matching-review' }],
      then: { hours: 504, workingDays: 15 },
    },
  ],
};

export { RFS_CODE_TABLES } from './rfs.code-tables.js';
export const RFS_WORKFLOWS = [RFS_REPORT, SERVICE_CASE, SERVICE_PLAN] as const;
export const RFS_RULES = [SERVICE_CASE_CONFIG, SERVICE_CASE_TIMERS] as const;
export const RFS_FORMS = [RFS_DETAILS, CANDIDACY, SERVICE_CLOSURE] as const;
