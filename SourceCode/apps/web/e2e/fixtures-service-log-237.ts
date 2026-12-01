import { PERSONS } from './fixtures-cps-ir';

/** Increment 237 (OOH-39, OOH-41; B12 and B13): synthetic service log, providers and code tables. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const PROGRAM_237 = {
  id: '0199c000-0000-7000-8000-00000000p237',
  personId: PERSONS.child.id,
  label: 'Out-of-home services - Foster care',
  startOn: iso(-20).slice(0, 10),
};

export const SERVICE_LOG_VIEW = {
  logs: [
    {
      id: '0199c000-0000-7000-8000-0000000000l1',
      version: 2,
      kind: 'vendor',
      service: 'Counseling',
      serviceType: 'counseling',
      serviceTypeLabel: 'Counseling',
      providerId: '0199c000-0000-7000-8000-00000000v237',
      providerExternalId: 'SYN-VND-237A',
      providerName: 'SYN Counseling Center',
      personIds: [PERSONS.child.id],
      programAssignmentId: PROGRAM_237.id,
      programName: PROGRAM_237.label,
      referredOn: iso(-5).slice(0, 10),
      frequency: 'Weekly',
      duration: '1 hour',
      estimatedStart: iso(-4),
      estimatedEnd: iso(26),
      plannedStart: iso(-4).slice(0, 10),
      plannedEnd: iso(26).slice(0, 10),
      actualStart: iso(-4).slice(0, 10),
      actualEnd: null,
      endReason: null,
      endReasonLabel: null,
      notes: null,
    },
    {
      id: '0199c000-0000-7000-8000-0000000000l2',
      version: 1,
      kind: 'agency',
      service: 'SYN parenting group',
      serviceType: null,
      serviceTypeLabel: null,
      providerId: null,
      providerExternalId: null,
      providerName: 'SYN Family Centre',
      personIds: [PERSONS.parent.id],
      programAssignmentId: null,
      programName: null,
      referredOn: null,
      frequency: null,
      duration: null,
      estimatedStart: null,
      estimatedEnd: null,
      plannedStart: iso(-3).slice(0, 10),
      plannedEnd: null,
      actualStart: null,
      actualEnd: null,
      endReason: null,
      endReasonLabel: null,
      notes: null,
    },
  ],
  programs: [PROGRAM_237],
};

export const SERVICE_PROVIDERS_237 = [
  {
    id: '0199c000-0000-7000-8000-00000000v238',
    externalId: 'SYN-VND-237B',
    name: 'SYN Tutoring Hub',
    type: 'residential',
    address: '12 SYN Avenue, SYN Town',
    phone: '555-0170',
    county: 'SYN Lake County',
  },
];

export const PURCHASES_237 = {
  authorizations: [
    {
      serviceLogId: '0199c000-0000-7000-8000-0000000000l1',
      authorizationNumber: 'PA-SYN-0001',
      status: 'approved',
    },
  ],
};

export const CODES_237: Record<string, { key: string; label: string }[]> = {
  'service-log-service-type': [
    { key: 'counseling', label: 'Counseling' },
    { key: 'tutoring', label: 'Tutoring' },
  ],
  'service-end-reason': [{ key: 'completed', label: 'Service completed' }],
  'visit-frequency': [{ key: 'weekly', label: 'Weekly' }],
  'visit-court-ordered': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
    { key: 'ordered-not-to-visit', label: 'Ordered not to visit' },
  ],
  'visit-conditions': [
    { key: 'supervised', label: 'Supervised' },
    { key: 'unsupervised', label: 'Unsupervised' },
  ],
  'visit-duration': [{ key: 'two-hours', label: 'Two hours' }],
  'visit-location': [
    { key: 'agency-office', label: 'Agency office' },
    { key: 'community', label: 'Community setting' },
  ],
  'visit-transportation': [
    { key: 'agency', label: 'Agency' },
    { key: 'parent', label: 'Parent or visitor' },
  ],
};
