/** The interface monitor (increment 166), synthetic. */
const CONFIG = {
  id: '0199c000-0000-7000-8000-0000000166c1',
  version: 2,
  enabled: true,
  enabledAt: '2026-10-30T14:00:00.000Z',
  trigger: 'event',
  everyMinutes: null,
  mappingVersion: 1,
  transport: 'file',
  endpointName: 'syn-drop',
  settings: { subfolder: 'afcars', writeManifest: true },
  updatedAt: '2026-10-30T14:00:00.000Z',
};

const ADAPTERS = [
  {
    id: 'afcars-file',
    name: 'AFCARS file delivery',
    description:
      'Delivers the approved AFCARS out-of-home care file (Children’s Bureau XML) to a drop folder for transmission.',
    direction: 'outbound',
    cite: '45 CFR 1355.52(e)(1); 1355.40–1355.47 (AFCARS)',
    consumes: ['reporting.AfcarsRun.Approved.v1'],
    transports: ['file'],
    mappings: [
      {
        version: 1,
        fields: [
          { from: 'runId', to: 'runId', required: true },
          { from: 'fileId', to: 'fileId', required: true },
        ],
      },
    ],
    settings: [
      { key: 'subfolder', label: 'Folder under the endpoint', type: 'text', required: false },
      {
        key: 'writeManifest',
        label: 'Write a manifest (hash and size) beside the file',
        type: 'boolean',
        required: false,
      },
    ],
    inbound: null,
    config: CONFIG,
    health: 'Failed',
    counts: { pending: 0, retrying: 0, deadLettered: 1, delivered: 1 },
    lastActivityAt: '2026-10-31T09:00:00.000Z',
  },
  {
    id: 'afcars-receipt',
    name: 'AFCARS transmission receipt',
    description: 'Records the receipt (accepted or refused) of a transmitted AFCARS file on its run.',
    direction: 'inbound',
    cite: '45 CFR 1355.52(e)(1); 1355.43 (AFCARS transmission)',
    consumes: [],
    transports: ['api'],
    mappings: [{ version: 1, fields: [] }],
    settings: [],
    inbound: { messageType: 'afcars-receipt', owner: 'reporting', fields: [{ key: 'runId', type: 'uuid' }] },
    config: null,
    health: 'Disabled',
    counts: { pending: 0, retrying: 0, deadLettered: 0, delivered: 0 },
    lastActivityAt: null,
  },
];

const message = (id: string, status: string, extra: object = {}) => ({
  id,
  version: 3,
  adapterId: 'afcars-file',
  direction: 'outbound',
  status,
  eventName: 'reporting.AfcarsRun.Approved.v1',
  attempts: 1,
  nextAttemptAt: null,
  lastError: null,
  deadLetterReason: null,
  payloadSha256: '5f2b8c0e9a1d4e7f00112233445566778899aabbccddeeff0011223344556677',
  payloadBytes: 2048,
  destinationRef: null,
  deliveredAt: null,
  replayCount: 0,
  createdAt: '2026-10-31T09:00:00.000Z',
  canReplay: status === 'dead-lettered',
  ...extra,
});

const DEAD = message('0199c000-0000-7000-8000-0000000166d1', 'dead-lettered', {
  attempts: 5,
  deadLetterReason: 'Failed 5 attempts; last: Error: synthetic folder unavailable',
});
const DELIVERED = message('0199c000-0000-7000-8000-0000000166d2', 'delivered', {
  destinationRef: 'AFCARS_OOH_27_202609.xml',
  createdAt: '2026-10-30T09:00:00.000Z',
});

export const INTERFACE_MOCKS: Record<string, unknown> = {
  '/interfaces/adapters': ADAPTERS,
  '/interfaces/adapters/afcars-file/config': { ...CONFIG, version: 3 },
  '/interfaces/messages': [DEAD, DELIVERED],
  [`/interfaces/messages/${DEAD.id}/replay`]: {
    ...DEAD,
    status: 'pending',
    canReplay: false,
    replayCount: 1,
  },
};
