import { describe, expect, it } from 'vitest';
import { chainContent, chainHash, GENESIS } from './audit-chain.js';

/** Migration 0223 added device_id, command_id and captured_at to audit.audit_event (mobile sync). */
describe('audit chain and the columns added by migration 0223', () => {
  const sealedBefore = {
    id: '01936f5e-8a2b-7c3d-9e4f-0a1b2c3d4e5f',
    seq: 41,
    agencyId: '01936f5e-0000-7000-8000-000000000001',
    occurredAt: new Date('2026-11-30T10:00:00Z'),
    actorId: '01936f5e-0000-7000-8000-000000000002',
    correlationId: 'corr-1234',
    action: 'investigation.case.viewed',
    entityType: 'investigation.case',
    entityId: '01936f5e-0000-7000-8000-000000000003',
    before: null,
    after: null,
    configVersion: null,
  };

  it('hashes a row sealed before the columns existed exactly as before, now that they read as null', () => {
    const readNow = {
      ...sealedBefore,
      deviceId: null,
      commandId: null,
      capturedAt: null,
      prevHash: 'x',
      hash: 'y',
    };
    expect(chainHash(GENESIS, readNow)).toBe(chainHash(GENESIS, sealedBefore));
  });

  it('covers the columns once they hold a value', () => {
    const fromDevice = {
      ...sealedBefore,
      deviceId: '01936f5e-0000-7000-8000-000000000004',
      commandId: '01936f5e-0000-7000-8000-000000000005',
      capturedAt: new Date('2026-11-30T09:55:00Z'),
    };
    const tampered = { ...fromDevice, capturedAt: new Date('2026-11-30T09:56:00Z') };
    expect(chainHash(GENESIS, fromDevice)).not.toBe(chainHash(GENESIS, sealedBefore));
    expect(chainHash(GENESIS, tampered)).not.toBe(chainHash(GENESIS, fromDevice));
  });

  it('leaves out only those three columns, and only when null', () => {
    expect(chainContent({ before: null, deviceId: null, after: 1 })).toEqual({ before: null, after: 1 });
    expect(chainContent({ deviceId: 'd' })).toEqual({ deviceId: 'd' });
  });
});
