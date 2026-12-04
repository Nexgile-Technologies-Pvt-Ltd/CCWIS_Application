import { uuidv7 } from '@ccwis/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 1 (technical documentation §6, C1–C4, C11; API contract):
 * device registration, bootstrap, the briefcase and changes, commands run by the contact services
 * with the device's ids, the ledger (applied once, duplicates, idempotency mismatch, dependencies,
 * versions) and the audit entries' device columns.
 * Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 1', () => {
  const w = mobileWorld();
  const { s, device, as, api, phone, commands, envelope, cpsNote, briefcase } = w;
  let t: MobileTenant;

  beforeAll(async () => {
    t = await w.start();
  });

  afterAll(async () => {
    await w.close();
  });

  it('needs mobile.app.use; registers the device', async () => {
    await api()
      .get('/api/v1/mobile/ping')
      .set(await phone('deskWorker'))
      .expect(403);
    const ping = await api()
      .get('/api/v1/mobile/ping')
      .set(await phone())
      .expect(200);
    expect(Date.parse(ping.body.serverTime)).not.toBeNaN();
    const reg = await api()
      .post('/api/v1/mobile/devices')
      .set(await phone())
      .send({
        deviceId: device,
        platform: 'android',
        osVersion: '15',
        appVersion: '1.0.0',
        model: 'SYN Pixel',
        mdmId: null,
        pushToken: 'synthetic-push-token',
        posture: { passcodeSet: true, rooted: false, attestation: null },
      })
      .expect(200);
    expect(reg.body).toEqual({ deviceId: device, status: 'active' });
    const [row] = await tenantQuery<{ user_id: string; platform: string; push_token: string }>(
      t.pool,
      t.agencyId,
      'SELECT user_id, platform, push_token FROM mobile.device WHERE id = $1',
      [device],
    );
    expect(row).toMatchObject({
      user_id: t.users['caseworker']!.id,
      platform: 'android',
      push_token: 'synthetic-push-token',
    });
  });

  it('bootstrap: session, mobile.settings, minimum version, reference versions, device status, conflict rules', async () => {
    await api()
      .get('/api/v1/mobile/bootstrap')
      .set(await as('caseworker'))
      .expect(422); // no x-device-id
    const b = await api()
      .get('/api/v1/mobile/bootstrap')
      .set(await phone())
      .expect(200);
    expect(b.body.session).toMatchObject({ userId: t.users['caseworker']!.id, timeZone: 'America/Chicago' });
    expect(b.body.session.permissions['mobile.app.use']).toBe('use');
    expect(b.body.settings).toEqual({
      offlineWindowHours: 72,
      historyDays: 90,
      maxFilesBytes: 2147483648,
      uploadMaxBytes: 26214400,
      caseWarnCount: 100,
      inactivityLockSeconds: 300,
      backgroundLockSeconds: 60,
      foregroundSyncSeconds: 120,
      probeTimeoutSeconds: 5,
      backoffMinSeconds: 5,
      backoffMaxSeconds: 900,
      clockWarnSeconds: 120,
      batchMaxCommands: 25,
      batchMaxBytes: 1048576,
      requestTimeoutSeconds: 30,
      lowBandwidthKbps: 64,
    });
    expect(b.body.minimumAppVersion).toBe('1.0.0');
    expect(b.body.device).toEqual({ status: 'active' });
    expect(b.body.conflictRules).toEqual([{ recordType: 'contact', field: '*', action: 'worker-chooses' }]);
    expect(b.body.referenceData.map((r: { key: string }) => r.key)).toContain('contact-type');
  });

  it('briefcase: the assigned open CPS case with its people, note settings, timers and the code tables', async () => {
    const b = await briefcase();
    const c = b.cases.find((x: { id: string }) => x.id === s['investigation']);
    expect(c).toMatchObject({ kind: 'cps', status: 'open', worker: { id: t.users['caseworker']!.id } });
    expect(Number.isSafeInteger(c.version)).toBe(true);
    expect(Date.parse(c.expiresAt) - Date.now()).toBeGreaterThan(71 * 3_600_000);
    expect(c.people.map((p: { personId: string }) => p.personId)).toEqual(
      expect.arrayContaining([s['child'], s['parent']]),
    );
    expect(c.contactSettings.required).toEqual(expect.any(Array));
    expect(c.contactPurposes).toContain('assessment');
    expect(c.intakeSummary.reportNumber).toEqual(expect.any(String));
    expect(c.reportReceivedAt).toEqual(expect.any(String));
    const types = b.referenceData.find((r: { key: string }) => r.key === 'contact-type');
    expect(types.values.map((v: { key: string }) => v.key)).toContain('face-to-face');
    expect(b.notifications).toEqual(expect.any(Array));
    expect(b.approvals).toEqual([]); // the caseworker decides no approvals
    // The download is audited per case, naming the device.
    const [audit] = await tenantQuery<{ device_id: string }>(
      t.pool,
      t.agencyId,
      "SELECT device_id FROM audit.audit_event WHERE action = 'mobile.case-downloaded' AND entity_id = $1 LIMIT 1",
      [s['investigation']],
    );
    expect(audit?.device_id).toBe(device);
  });

  it('contact.record: the device id becomes the note id; the ledger and audit commit with it; a resend is a duplicate', async () => {
    const cmd = envelope('contact.record', cpsNote());
    s['note'] = cmd.recordId;
    const [r] = await commands([cmd]);
    expect(r, JSON.stringify(r)).toMatchObject({
      commandId: cmd.commandId,
      result: 'applied',
      record: { id: cmd.recordId, version: 0 },
    });
    expect(r!.record!['contactNumber']).toMatch(/^CN-/);
    const [ledger] = await tenantQuery<{
      device_id: string;
      type: string;
      record_id: string;
      captured_at: Date;
    }>(
      t.pool,
      t.agencyId,
      'SELECT device_id, type, record_id, captured_at FROM mobile.sync_command WHERE command_id = $1',
      [cmd.commandId],
    );
    expect(ledger).toMatchObject({ device_id: device, type: 'contact.record', record_id: cmd.recordId });
    expect(ledger!.captured_at.toISOString()).toBe(new Date(cmd.capturedAt).toISOString());
    const audit = await tenantQuery<{ device_id: string; captured_at: Date }>(
      t.pool,
      t.agencyId,
      'SELECT device_id, captured_at FROM audit.audit_event WHERE command_id = $1',
      [cmd.commandId],
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit.every((a) => a.device_id === device)).toBe(true);
    // Sent again after a lost response: the first answer, no second note.
    const [again] = await commands([cmd]);
    expect(again).toMatchObject({ result: 'duplicate', record: r!.record });
    const notes = await tenantQuery<{ n: number }>(
      t.pool,
      t.agencyId,
      'SELECT count(*)::int AS n FROM investigation.contact WHERE id = $1',
      [cmd.recordId],
    );
    expect(notes[0]!.n).toBe(1);
    // The same command id with other content is refused; a new command for the same note id too.
    const [mismatch] = await commands([{ ...cmd, payload: cpsNote('SYN: different') }]);
    expect(mismatch).toMatchObject({ result: 'rejected', error: { code: 'IDEMPOTENCY_MISMATCH' } });
    const [taken] = await commands([{ ...envelope('contact.record', cpsNote()), recordId: cmd.recordId }]);
    expect(taken).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });
  });

  it('the contact service validates: required fields are refused with field details', async () => {
    const { locationCode: _omit, ...partial } = cpsNote();
    const [r] = await commands([envelope('contact.record', partial)]);
    expect(r).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });
    expect(r!.error!.details.map((d) => d.field)).toContain('locationCode');
  });

  it('dependsOn waits for the command it names; contact.update checks the version; contact.revise', async () => {
    const [pending] = await commands([envelope('contact.update', cpsNote(), { dependsOn: [uuidv7()] })]);
    expect(pending!.result).toBe('dependency-pending');
    const update = envelope('contact.update', cpsNote('SYN: corrected note.'), {
      recordId: s['note'],
      baseVersion: 0,
    });
    const [u] = await commands([update]);
    expect(u).toMatchObject({ result: 'applied', record: { id: s['note'], version: 1 } });
    const [stale] = await commands([
      envelope('contact.update', cpsNote('SYN: from an old copy.'), { recordId: s['note'], baseVersion: 0 }),
    ]);
    expect(stale).toMatchObject({ result: 'conflict', error: { code: 'VERSION_CONFLICT' } });
    const [rev] = await commands([
      envelope('contact.revise', { narrative: 'SYN: revised.' }, { recordId: s['note'] }),
    ]);
    expect(rev).toMatchObject({ result: 'applied', record: { id: s['note'] } });
  });

  it('changes: what differs from the versions the device holds, and nothing when it is current', async () => {
    const before = await briefcase();
    const c = before.cases.find((x: { id: string }) => x.id === s['investigation']);
    const held = {
      cases: [{ kind: 'cps', id: s['investigation'], version: c.version }],
      contacts: c.contacts.map((n: { id: string; version: number }) => ({ id: n.id, version: n.version })),
      referenceData: before.referenceData.map((r: { key: string; version: number }) => ({
        key: r.key,
        version: r.version,
      })),
    };
    const same = await api()
      .post('/api/v1/mobile/changes')
      .set(await phone())
      .send({ held })
      .expect(200);
    expect(same.body).toMatchObject({
      cases: [],
      removedCases: [],
      contacts: [],
      removedContacts: [],
      referenceData: [],
    });
    // Another note changes the case and adds a note the device does not hold.
    const [r] = await commands([envelope('contact.record', cpsNote('SYN: second visit.'))]);
    expect(r!.result).toBe('applied');
    const ch = await api()
      .post('/api/v1/mobile/changes')
      .set(await phone())
      .send({ held })
      .expect(200);
    expect(ch.body.cases.map((x: { id: string }) => x.id)).toEqual([s['investigation']]);
    expect(ch.body.contacts.map((n: { id: string }) => n.id)).toContain(r!.record!['id']);
    expect(ch.body.contacts[0]).toMatchObject({ caseKind: 'cps', caseId: s['investigation'] });
  });

  it('record.viewed: the offline view is in the audit trail with the time on the device', async () => {
    const at = new Date(Date.now() - 30 * 60_000).toISOString();
    const [r] = await commands([
      envelope(
        'record.viewed',
        { entityType: 'investigation.case', entityId: s['investigation'], event: 'viewed', at },
        { caseRef: null, recordId: null },
      ),
    ]);
    expect(r!.result).toBe('applied');
    const [row] = await tenantQuery<{ captured_at: Date; device_id: string }>(
      t.pool,
      t.agencyId,
      "SELECT captured_at, device_id FROM audit.audit_event WHERE action = 'investigation.case.viewed' AND command_id = $1",
      [r!.commandId],
    );
    expect(row?.device_id).toBe(device);
    expect(row?.captured_at.toISOString()).toBe(at);
  });
});
