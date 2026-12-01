/** Increment 103 (CJAMS SUMMARY tab): the intake as a case shows it. Synthetic data only. */
export const INTAKE_SUMMARY = {
  reportId: '0199c000-0000-7000-8000-0000000000r1',
  reportNumber: 'IR-26-00001',
  receivedAt: '2026-10-15T14:00:00Z',
  channel: 'phone',
  purpose: 'cps',
  restricted: false,
  narrative: 'SYN narrative: the child was left alone for two days.',
  reporter: {
    name: 'SYN Teacher',
    role: 'education',
    organization: 'SYN Elementary School',
    phone: '555-0100',
    email: null,
    address: null,
  },
  headOfHouseholdPersonId: null,
  dangerToWorker: true,
  // Increment 181: the intake's quick person cards, shown on the case Household tab.
  quickPersons: [
    {
      id: '0199c000-0000-7000-8000-0000000000q1',
      givenName: 'SYN',
      familyName: 'Quickcard',
      roles: ['alleged-victim'],
      resolvedPersonId: null,
    },
  ],
};
