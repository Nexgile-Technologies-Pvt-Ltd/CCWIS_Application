import { PERSONS } from './fixtures-cps-ir';

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** Increment 93 (CJAMS): a draft service agreement on the open service case, synthetic. */
export const DRAFT_AGREEMENT = {
  id: '0199c000-0000-7000-8000-0000000000a1',
  version: 1,
  agreementOn: iso(-3).slice(0, 10),
  signatureObtained: false,
  signedOn: null,
  familyMemberIds: [PERSONS.parent.id],
  collateral: null,
  reason: 'SYN: the school asked for help after repeated absences.',
  status: 'draft',
  decisionNote: null,
};
