import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** Youth credit checks (increment 51): one blocked without an SSN, one with reports received. */
const base = {
  caseId: SERVICE_CASE_IN_CARE.id,
  personId: SERVICE_CASE_IN_CARE.removals[0]!.childPersonId,
  youthName: 'SYN Rowan Removalfield',
  caseNumber: 'SVC-26-00002',
  identityNote: null,
  reviewedOn: null,
  reviewNote: null,
  disputeFiledOn: null,
  disputeNote: null,
};
export const CREDIT_BLOCKED = {
  ...base,
  id: '0199c000-0000-7000-8000-0000000051c1',
  status: 'blocked',
  identityMethod: null,
  submittedOn: null,
  results: [],
  createdAt: '2026-10-10T12:00:00.000Z',
};
export const CREDIT_RECEIVED = {
  ...base,
  id: '0199c000-0000-7000-8000-0000000051c2',
  status: 'received',
  identityMethod: 'ssn',
  submittedOn: '2026-10-01',
  results: [
    { bureau: 'equifax', outcome: 'no-record', receivedOn: '2026-10-05', note: null },
    { bureau: 'experian', outcome: 'no-record', receivedOn: '2026-10-05', note: null },
    { bureau: 'transunion', outcome: 'record', receivedOn: '2026-10-06', note: 'SYN: one account found' },
  ],
  createdAt: '2026-10-01T12:00:00.000Z',
};
export const CREDIT_SUBMITTED = {
  ...CREDIT_RECEIVED,
  id: '0199c000-0000-7000-8000-0000000051c3',
  status: 'submitted',
  results: [{ bureau: 'experian', outcome: 'failed', receivedOn: '2026-10-05', note: 'SYN: file rejected' }],
};
export const CREDIT_CASE_VIEW = { canWork: true, checks: [CREDIT_BLOCKED, CREDIT_RECEIVED] };
export const CREDIT_ALL = [CREDIT_BLOCKED, CREDIT_SUBMITTED, CREDIT_RECEIVED];
export const CREDIT_CODES: Record<string, { key: string; label: string }[]> = {
  'credit-bureau': [
    { key: 'equifax', label: 'Equifax' },
    { key: 'experian', label: 'Experian' },
    { key: 'transunion', label: 'TransUnion' },
  ],
};
