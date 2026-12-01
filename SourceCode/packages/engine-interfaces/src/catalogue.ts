import { eventName } from '@ccwis/contracts';
import type { AdapterDefinition, RetryPolicy } from './contract.js';

/** Events the reference adapters use (owned by `reporting`; declared here so the engine stays pure). */
export const AFCARS_RUN_APPROVED = eventName('reporting', 'AfcarsRun', 'Approved');

/** Default retry policy: 5 attempts, from 1 minute doubling to at most 1 hour. */
export const DEFAULT_ADAPTER_RETRY: RetryPolicy = {
  maxAttempts: 5,
  baseDelayMs: 60_000,
  maxDelayMs: 60 * 60_000,
};

/**
 * Reference outbound adapter (increment 166): the AFCARS out-of-home care file the director
 * approved (45 CFR 1355.40–1355.47), frozen by `reporting` at approval, delivered to a drop folder
 * for the agency's transmission step. No external endpoint: the folder is named by the deployment.
 */
export const AFCARS_FILE_ADAPTER: AdapterDefinition = {
  id: 'afcars-file',
  name: 'AFCARS file delivery',
  description:
    'Delivers the approved AFCARS out-of-home care file (Children’s Bureau XML) to a drop folder for transmission.',
  direction: 'outbound',
  consumes: [AFCARS_RUN_APPROVED],
  transports: ['file'],
  payload: 'outbound-file',
  mappings: [
    {
      version: 1,
      fields: [
        { from: 'runId', to: 'runId', required: true },
        { from: 'periodStart', to: 'periodStart', required: true },
        { from: 'periodEnd', to: 'periodEnd', required: true },
        { from: 'fileId', to: 'fileId', required: true },
      ],
    },
  ],
  settings: [
    {
      key: 'subfolder',
      label: 'Folder under the endpoint',
      type: 'text',
      required: false,
      pattern: '^[a-z0-9][a-z0-9-]{0,39}$',
    },
    {
      key: 'writeManifest',
      label: 'Write a manifest (hash and size) beside the file',
      type: 'boolean',
      required: false,
    },
  ],
  retry: DEFAULT_ADAPTER_RETRY,
  cite: '45 CFR 1355.52(e)(1); 1355.40–1355.47 (AFCARS)',
};

/**
 * Reference inbound adapter (increment 166): the acknowledgement that a transmitted AFCARS file was
 * received (or refused), recorded on the run by `reporting`. The partner (or the data lead's tool)
 * posts it to the intake route with a service identity; nothing calls out.
 */
export const AFCARS_RECEIPT_ADAPTER: AdapterDefinition = {
  id: 'afcars-receipt',
  name: 'AFCARS transmission receipt',
  description: 'Records the receipt (accepted or refused) of a transmitted AFCARS file on its run.',
  direction: 'inbound',
  consumes: [],
  transports: ['api'],
  payload: 'event',
  mappings: [{ version: 1, fields: [] }],
  settings: [],
  retry: DEFAULT_ADAPTER_RETRY,
  inbound: {
    messageType: 'afcars-receipt',
    owner: 'reporting',
    fields: [
      { key: 'runId', type: 'uuid', required: true },
      { key: 'receivedOn', type: 'date', required: true },
      { key: 'outcome', type: 'code', required: true, options: ['accepted', 'refused'] },
      { key: 'reference', type: 'text', required: true, max: 100 },
      { key: 'note', type: 'text', required: false, max: 500 },
    ],
  },
  cite: '45 CFR 1355.52(e)(1); 1355.43 (AFCARS transmission)',
};

/** The product's adapter catalogue. Real partner adapters (D-8) are added here as data. */
export const ADAPTER_CATALOGUE: readonly AdapterDefinition[] = [AFCARS_FILE_ADAPTER, AFCARS_RECEIPT_ADAPTER];

export const adapterById = (
  id: string,
  catalogue: readonly AdapterDefinition[] = ADAPTER_CATALOGUE,
): AdapterDefinition | undefined => catalogue.find((a) => a.id === id);
