import { SERVICE_CASE_OPEN } from './fixtures-casework';

/** Increment 151: an open case with no plan yet (the Add Service Plan form). */
export const SERVICE_CASE_NO_PLAN = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-0000000000s9',
  caseNumber: 'SVC-26-00009',
  plan: null,
  planVersions: [],
};

/** Increment 151: the supervisor reviewing a pending version captures signatures (CJAMS). */
export const SERVICE_CASE_PLAN_PENDING = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-0000000000s8',
  caseNumber: 'SVC-26-00008',
  isFamilyWorker: false,
  plan: { ...SERVICE_CASE_OPEN.plan, status: 'submitted', supervisorMaySign: true },
};

/** Increment 151: code values the service plan loads. */
export const SERVICE_PLAN_CODES: Record<string, { key: string; label: string }[]> = {
  // CJAMS goal, candidacy and EBP values (part of each list).
  'service-plan-goal': [
    { key: 'parenting-youth', label: 'Parenting youth needs are met' },
    { key: 'health-needs', label: 'Youth physical and mental health needs are met' },
    {
      key: 'safely-at-home',
      label: 'Youth are safely maintained in their homes whenever possible and appropriate',
    },
  ],
  'plan-item-status': [
    { key: 'in-progress', label: 'In progress' },
    { key: 'achieved', label: 'Achieved' },
  ],
  'candidacy-track': [
    { key: 'prevention', label: 'Prevention services eligibility (Family First)' },
    { key: 'traditional', label: 'Traditional eligibility' },
  ],
  'candidacy-criterion': [
    { key: 'djs-involvement', label: 'Juvenile Justice Involvement' },
    { key: 'other', label: 'Other' },
    { key: 'prior-child-welfare', label: 'Prior Child Welfare Experience' },
  ],
  'ebp-utilization': [
    { key: 'utilized', label: 'EBP Utilized' },
    { key: 'not-utilized', label: 'EBP Not Utilized' },
  ],
  'ebp-reason': [{ key: 'not-available', label: 'Not Available at the Local Agency' }],
  'inhome-assessment-type': [{ key: 'mfira', label: 'Family Risk Assessment' }],
};

/** Increment 151: the Add Service Plan form, the supervisor's signatures and POSC on an in-home case. */
export const SERVICE_PLAN_ROUTES: Record<string, unknown> = {
  [`/casework/cases/${SERVICE_CASE_NO_PLAN.id}`]: SERVICE_CASE_NO_PLAN,
  [`/casework/cases/${SERVICE_CASE_PLAN_PENDING.id}`]: SERVICE_CASE_PLAN_PENDING,
  [`/casework/cases/${SERVICE_CASE_OPEN.id}/safe-care-plans`]: [],
};
