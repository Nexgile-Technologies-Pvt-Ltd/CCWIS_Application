import { describe, expect, it } from 'vitest';
import { ADAPTER_CATALOGUE, AFCARS_FILE_ADAPTER, AFCARS_RECEIPT_ADAPTER, adapterById } from './catalogue.js';
import { IMPLEMENTED_TRANSPORTS } from './contract.js';
import { validateInbound } from './inbound.js';
import { applyMapping, latestMapping, mappingVersion, safeFileName } from './mapping.js';
import { isSecretRef, secretRefsOf, validateSettings } from './settings.js';

describe('adapter catalogue (increment 166)', () => {
  it('declares unique ids, a mapping version and only implemented transports', () => {
    const ids = ADAPTER_CATALOGUE.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ADAPTER_CATALOGUE) {
      expect(a.mappings.length).toBeGreaterThan(0);
      expect(a.transports.every((t) => IMPLEMENTED_TRANSPORTS.includes(t))).toBe(true);
      if (a.direction !== 'outbound') expect(a.inbound).toBeDefined();
      if (a.direction !== 'inbound') expect(a.consumes.length).toBeGreaterThan(0);
    }
    expect(adapterById('afcars-file')).toBe(AFCARS_FILE_ADAPTER);
    expect(adapterById('nope')).toBeUndefined();
  });
});

describe('mapping', () => {
  const v1 = mappingVersion(AFCARS_FILE_ADAPTER, 1)!;

  it('copies only the declared fields', () => {
    const result = applyMapping(v1, {
      runId: 'SYN-RUN',
      periodStart: '2026-04-01',
      periodEnd: '2026-09-30',
      fileId: 'SYN-FILE',
      childName: 'SYN must not travel',
    });
    expect(result).toEqual({
      ok: true,
      fields: { runId: 'SYN-RUN', periodStart: '2026-04-01', periodEnd: '2026-09-30', fileId: 'SYN-FILE' },
      fileName: null,
    });
  });

  it('fails when a required field is missing', () => {
    const result = applyMapping(v1, { runId: 'SYN-RUN', periodStart: 'x', periodEnd: 'y', fileId: null });
    expect(result).toEqual({
      ok: false,
      issues: [{ field: 'fileId', message: 'The source has no fileId.' }],
    });
  });

  it('fills a file name template with safe characters and reads dot paths', () => {
    const result = applyMapping(
      { version: 2, fields: [{ from: 'run.id', to: 'id', required: true }], fileName: 'SYN_{id}.json' },
      { run: { id: '../SYN 1' } },
    );
    expect(result.ok && result.fileName).toBe('SYN_.._SYN_1.json');
    expect(safeFileName('a/b\\c')).toBe('a_b_c');
    expect(latestMapping(AFCARS_FILE_ADAPTER)).toBe(1);
  });
});

describe('settings', () => {
  const fields = [
    ...AFCARS_FILE_ADAPTER.settings,
    { key: 'token', label: 'Token', type: 'secret-ref' as const, required: true },
    { key: 'batch', label: 'Batch size', type: 'integer' as const, required: false, min: 1, max: 10 },
  ];

  it('accepts names of secrets and refuses what looks like a secret value', () => {
    expect(isSecretRef('env:SYN_PARTNER_TOKEN')).toBe(true);
    expect(isSecretRef('sm:ccwis/dev/syn-partner')).toBe(true);
    expect(isSecretRef('s3cr3t-value')).toBe(false);
    expect(validateSettings(fields, { token: 'hunter2' })).toEqual([
      {
        field: 'token',
        message: 'Enter the name of a secret (env:NAME or sm:path), never the secret itself.',
      },
    ]);
  });

  it('refuses undeclared keys, bad formats and out-of-range numbers', () => {
    const issues = validateSettings(fields, {
      token: 'env:SYN_TOKEN',
      subfolder: '../escape',
      writeManifest: 'yes',
      batch: 11,
      url: 'https://partner.example.test',
    });
    expect(issues.map((i) => i.field)).toEqual(['url', 'subfolder', 'writeManifest', 'batch']);
    expect(validateSettings(fields, {})).toEqual([{ field: 'token', message: 'Token is required.' }]);
    expect(secretRefsOf(fields, { token: 'env:SYN_TOKEN', subfolder: 'afcars' })).toEqual({
      token: 'env:SYN_TOKEN',
    });
  });
});

describe('inbound validation', () => {
  const contract = AFCARS_RECEIPT_ADAPTER.inbound!;
  const valid = {
    runId: '0199c000-0000-7000-8000-000000000166',
    receivedOn: '2026-11-01',
    outcome: 'accepted',
    reference: 'SYN-ACK-1',
  };

  it('accepts a message that matches the contract', () => {
    expect(validateInbound(contract, valid)).toEqual({ ok: true, value: valid });
  });

  it('refuses undeclared fields, wrong types and missing required fields', () => {
    const result = validateInbound(contract, {
      ...valid,
      runId: 'not-an-id',
      outcome: 'maybe',
      receivedOn: undefined,
      childName: 'SYN',
    });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.issues.map((i) => i.field).sort()).toEqual([
        'childName',
        'outcome',
        'receivedOn',
        'runId',
      ]);
    expect(validateInbound(contract, [valid]).ok).toBe(false);
  });
});
