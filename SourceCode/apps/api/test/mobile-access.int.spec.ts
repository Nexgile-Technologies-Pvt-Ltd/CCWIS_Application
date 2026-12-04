import { createHash } from 'node:crypto';
import { uuidv7 } from '@ccwis/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { noteFields, tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 2 (technical documentation §5.1, §6.6, §7, C7, §12.1): files
 * with the device's document ids, commands not run yet, the batch limit, the service case, briefcase
 * add and remove, access lost while offline (exception queue) and revoked devices.
 * Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 2', () => {
  const w = mobileWorld();
  const { s, device, as, api, phone, commands, envelope, cpsNote, briefcase } = w;
  let t: MobileTenant;

  beforeAll(async () => {
    t = await w.start();
    await w.register();
    const [note] = await commands([envelope('contact.record', cpsNote())]);
    s['note'] = String(note!.record!['id']);
  });

  afterAll(async () => {
    await w.close();
  });

  it.skipIf(!s3)(
    'file.attach and file.complete: the device id is the document id; a resent complete counts as done',
    async () => {
      const bytes = Buffer.from('%PDF-1.4\n% SYN synthetic document\n');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const attach = envelope('file.attach', {
        subjectType: 'investigation.contact',
        subjectId: s['note'],
        category: 'case-records',
        title: 'SYN visit form',
        fileName: 'syn-visit.pdf',
        contentType: 'application/pdf',
        sizeBytes: bytes.length,
        sha256,
      });
      const [a] = await commands([attach]);
      expect(a, JSON.stringify(a)).toMatchObject({
        result: 'applied',
        record: { id: attach.recordId, documentId: attach.recordId },
      });
      const put = await fetch(String(a!.record!['uploadUrl']), {
        method: 'PUT',
        headers: { 'content-type': 'application/pdf', 'content-length': String(bytes.length) },
        body: bytes,
      });
      expect(put.ok).toBe(true);
      const complete = envelope(
        'file.complete',
        { documentId: attach.recordId },
        { recordId: attach.recordId, dependsOn: [attach.commandId] },
      );
      const [c] = await commands([complete]);
      expect(c).toMatchObject({ result: 'applied', record: { documentId: attach.recordId, sha256 } });
      // A second completion (its answer was lost and the device made a new command): done, not an error.
      const [again] = await commands([{ ...complete, commandId: uuidv7() }]);
      expect(again).toMatchObject({ result: 'applied', record: { sha256 } });
      // A fresh URL for a completed upload is refused.
      await api()
        .post(`/api/v1/mobile/files/${attach.recordId}/upload-url`)
        .set(await phone())
        .expect(422);
      // Video waits for C7.
      const [video] = await commands([
        envelope('file.attach', { ...attach.payload, contentType: 'video/mp4', fileName: 'syn.mp4' }),
      ]);
      expect(video).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });
    },
  );

  it('commands no CCWIS service runs yet are refused, never lost', async () => {
    const [r] = await commands([envelope('file.annotate', {})]);
    expect(r).toMatchObject({ result: 'rejected', error: { code: 'UNSUPPORTED_COMMAND' } });
  });

  it('a batch over 25 commands is refused with 413', async () => {
    const many = Array.from({ length: 26 }, () => envelope('ui.event', {}));
    await api()
      .post('/api/v1/mobile/commands')
      .set(await phone())
      .send({ commands: many })
      .expect(413);
  });

  it('the service case of the same family: in the briefcase with its monthly visits; a note goes through casework', async () => {
    await api()
      .post(`/api/v1/investigation/cases/${s['investigation']}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: services needed' })
      .expect(201);
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === 'investigation.case-request');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
    const cps = await api()
      .get(`/api/v1/investigation/cases/${s['investigation']}`)
      .set(await as('caseworker'))
      .expect(200);
    s['case'] = cps.body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    const b = await briefcase();
    const svc = b.cases.find((x: { id: string }) => x.id === s['case']);
    expect(svc).toMatchObject({ kind: 'service', status: 'open' });
    expect(svc.visits).toEqual(expect.any(Array));
    const note = {
      type: 'face-to-face',
      purposes: ['case-closure'],
      participantPersonIds: [s['child']],
      ...noteFields(new Date().toISOString(), [s['child']!]),
      locationCode: 'provider-location',
      narrative: 'SYN: service case visit.',
    };
    const cmd = envelope('contact.record', note, { caseRef: { kind: 'service', id: s['case'] } });
    const [r] = await commands([cmd]);
    expect(r, JSON.stringify(r)).toMatchObject({ result: 'applied', record: { id: cmd.recordId } });
    const rows = await tenantQuery<{ n: number }>(
      t.pool,
      t.agencyId,
      'SELECT count(*)::int AS n FROM casework.case_contact WHERE id = $1',
      [cmd.recordId],
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('briefcase add and remove: a removed case leaves the device; it comes back when added', async () => {
    const b = await briefcase();
    const c = b.cases.find((x: { id: string }) => x.id === s['investigation']);
    await api()
      .delete(`/api/v1/mobile/briefcase/cases/cps/${s['investigation']}`)
      .set(await phone())
      .expect(204);
    const held = {
      cases: [{ kind: 'cps', id: s['investigation'], version: c.version }],
      contacts: [],
      referenceData: [],
    };
    const ch = await api()
      .post('/api/v1/mobile/changes')
      .set(await phone())
      .send({ held })
      .expect(200);
    expect(ch.body.removedCases).toEqual([
      { kind: 'cps', id: s['investigation'], reason: 'removed-by-worker' },
    ]);
    const added = await api()
      .post(`/api/v1/mobile/briefcase/cases/cps/${s['investigation']}`)
      .set(await phone())
      .expect(200);
    expect(added.body).toMatchObject({ kind: 'cps', id: s['investigation'] });
    expect((await briefcase()).cases.map((x: { id: string }) => x.id)).toContain(s['investigation']);
  });

  it('access lost while offline: refused as access-lost, kept encrypted in the exception queue', async () => {
    // The case is reassigned in CCWIS while the device holds work for it.
    await tenantQuery(
      t.pool,
      t.agencyId,
      'UPDATE investigation.investigation SET worker_id = $1 WHERE id = $2',
      [t.users['otherWorker']!.id, s['investigation']],
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      "UPDATE mobile.briefcase_case SET action = 'removed' WHERE case_id = $1",
      [s['investigation']],
    );
    const cmd = envelope('contact.record', cpsNote('SYN: written offline after reassignment.'));
    const [r] = await commands([cmd]);
    expect(r).toMatchObject({ result: 'forbidden', reason: 'access-lost' });
    const [queued] = await tenantQuery<{ reason: string; item_encrypted: string; case_id: string }>(
      t.pool,
      t.agencyId,
      'SELECT reason, item_encrypted, case_id FROM mobile.sync_exception WHERE command_id = $1',
      [cmd.commandId],
    );
    expect(queued).toMatchObject({ reason: 'access-lost', case_id: s['investigation'] });
    expect(queued!.item_encrypted).toMatch(/^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(queued!.item_encrypted).not.toContain('SYN');
  });

  it('a revoked device is told at bootstrap and refused everywhere else; admins only', async () => {
    await api()
      .post(`/api/v1/mobile/admin/devices/${device}/revoke`)
      .set(await as('caseworker'))
      .expect(403);
    const list = await api()
      .get('/api/v1/mobile/admin/devices')
      .set(await as('admin'))
      .expect(200);
    expect(list.body.devices.map((d: { deviceId: string }) => d.deviceId)).toContain(device);
    const revoked = await api()
      .post(`/api/v1/mobile/admin/devices/${device}/revoke`)
      .set(await as('admin'))
      .expect(200);
    expect(revoked.body.status).toBe('revoked');
    const b = await api()
      .get('/api/v1/mobile/bootstrap')
      .set(await phone())
      .expect(200);
    expect(b.body.device).toEqual({ status: 'revoked' });
    const refused = await api()
      .post('/api/v1/mobile/commands')
      .set(await phone())
      .send({
        commands: [
          envelope('ui.event', {
            entityType: 'investigation.case',
            entityId: s['investigation'],
            event: 'opened',
          }),
        ],
      })
      .expect(403);
    expect(refused.body.code).toBe('DEVICE_REVOKED');
    await api()
      .get('/api/v1/mobile/briefcase')
      .set(await phone())
      .expect(403);
  });
});
