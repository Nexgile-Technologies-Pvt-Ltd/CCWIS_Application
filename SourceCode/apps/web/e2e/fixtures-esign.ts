import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/** Increment 70: a case document and an envelope out for signature (synthetic). */
export const CASE_DOCUMENTS = [
  {
    id: '0199c000-0000-7000-8000-0000000070d1',
    title: 'SYN placement agreement',
    categoryKey: 'signed-agreements',
    contentType: 'application/pdf',
    scanStatus: 'clean',
    completed: true,
  },
];

export const ESIGN_VIEW = {
  canWork: true,
  methods: ['typed', 'drawn'],
  envelopes: [
    {
      id: '0199c000-0000-7000-8000-0000000070e1',
      title: 'SYN placement agreement',
      documentId: CASE_DOCUMENTS[0]!.id,
      childPersonId: SERVICE_CASE_IN_CARE.removals[0]!.childPersonId,
      status: 'out-for-signature',
      sentAt: '2026-10-11T15:00:00.000Z',
      executedAt: null,
      voidReason: null,
      signers: [
        {
          id: '0199c000-0000-7000-8000-0000000070s1',
          position: 1,
          role: 'parent',
          name: 'SYN Morgan Fieldstone',
          delivery: 'in-person',
          status: 'pending',
          method: null,
          drawn: false,
          identityCheck: null,
          signedAt: null,
        },
        {
          id: '0199c000-0000-7000-8000-0000000070s2',
          position: 2,
          role: 'worker',
          name: 'SYN Case Worker',
          delivery: 'in-person',
          status: 'pending',
          method: null,
          drawn: false,
          identityCheck: null,
          signedAt: null,
        },
      ],
    },
  ],
};

export const ESIGN_CODES: Record<string, { key: string; label: string }[]> = {
  'document-category': [
    { key: 'case-records', label: 'Case records' },
    { key: 'signed-agreements', label: 'Signed agreements and plans' },
  ],
  'signer-role': [
    { key: 'parent', label: 'Parent' },
    { key: 'worker', label: 'Caseworker' },
  ],
  'signature-delivery': [{ key: 'in-person', label: 'In person with the worker' }],
  'signature-identity-check': [
    { key: 'photo-id', label: 'Photo identification' },
    { key: 'known-to-worker', label: 'Known to the worker' },
  ],
};

/** Increment 76 (Q70-1): the certificate of an executed envelope (synthetic hash and names). */
export const ESIGN_CERTIFICATE = {
  envelopeId: '0199c000-0000-7000-8000-0000000076e1',
  title: 'SYN placement agreement',
  caseNumber: 'SVC-26-00076',
  child: { name: 'SYN Avery Fieldstone', personNumber: 'P-26-00076' },
  document: {
    title: 'SYN placement agreement',
    sha256: 'a'.repeat(64),
    unchanged: true,
  },
  sentAt: '2026-10-11T15:00:00.000Z',
  executedAt: '2026-10-12T15:00:00.000Z',
  executedBy: 'SYN Case Supervisor',
  issuedAt: '2026-10-15T15:00:00.000Z',
  issuedBy: 'SYN Case Worker',
  signers: [
    {
      position: 1,
      role: 'Parent',
      name: 'SYN Morgan Fieldstone',
      status: 'signed',
      method: 'typed',
      typedName: 'SYN Morgan Fieldstone',
      drawnImage: null,
      identityCheck: 'Photo identification',
      attested: true,
      signedAt: '2026-10-11T16:00:00.000Z',
      signedSha256: 'a'.repeat(64),
      hashMatches: true,
      capturedBy: 'SYN Case Worker',
    },
  ],
};
