/** Increment 98 (CJAMS intake extras) and increment 94 (approval history) fixtures, split from fixtures-cps-ir.ts. */
const iso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

export const INTAKE_EXTRAS = {
  // Increment 148 (CJAMS Narrative and Decision tabs).
  narrativeHtml: '<p><strong>SYN narrative:</strong> bruising on the child’s arm.</p>' as string | null,
  narrativeUpdatedAt: new Date(Date.now() - 3_600_000).toISOString(),
  historyClearanceInfo: null as string | null,
  channelLabel: 'Phone',
  createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  purposeFields: { anonymousReporter: true, historyClearanceRequired: true },
  jurisdictions: ['SYN County', 'SYN North County'],
  decisionRows: [{ subType: 'ir', codeTable: 'case-pathway', recommendation: null as string | null }],
  workerStatus: null as string | null,
  quickPersons: [
    {
      id: '0199c000-0000-7000-8000-0000000000q1',
      givenName: 'SYN',
      familyName: 'Quickcard',
      birthDate: null,
      age: 7,
      sex: null,
      roles: ['alleged-victim'],
      resolvedPersonId: null,
    },
  ],
  intakeContacts: [
    {
      id: '0199c000-0000-7000-8000-0000000000k1',
      occurredAt: iso(-1),
      type: 'reporter-callback',
      method: 'phone',
      contactName: 'SYN Reporter',
      participantIds: [],
      summary: 'SYN: the reporter confirmed the address.',
    },
  ],
};

/** Increment 94: decided approvals (All approval records). */
export const APPROVAL_HISTORY = [
  {
    id: 'ap-9',
    version: 1,
    kind: 'casework.service-agreement',
    title: 'Service agreement · SVC-26-00001',
    summary: 'Service agreement submitted',
    submittedAt: iso(-30),
    dueAt: iso(-6),
    ownSubmission: false,
    link: '/app/casework/cases/0199c000-0000-7000-8000-0000000000s1',
    group: 'case',
    event: 'Service agreement submitted',
    submittedByName: 'SYN Case Worker',
    assignedTo: null,
    assignedToMe: false,
    assignedToName: null,
    status: 'approved',
    decidedByName: 'SYN Case Supervisor',
    decidedAt: iso(-20),
    note: 'Synthetic review note',
  },
];
