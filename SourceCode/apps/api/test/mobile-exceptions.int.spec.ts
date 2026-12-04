import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overrideRule } from './config-override.js';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 7 (technical documentation §7, C12, C17): the sync
 * exception queue. A command refused for lost access waits there encrypted; the case's supervisor
 * reads it and records what was done, a device administrator sees the facts; a conflict the
 * agency's rules send to an administrator waits there too. Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 7: the exception queue', () => {
  const w = mobileWorld();
  const { s, as, api, commands, envelope, cpsNote } = w;
  let t: MobileTenant;

  beforeAll(async () => {
    t = await w.start();
    await w.register();
  });

  afterAll(async () => {
    await w.close();
  });

  it('C17: a conflict the agency rules send to an administrator waits in the exception queue', async () => {
    const [note] = await commands([envelope('contact.record', cpsNote('SYN: first copy.'))]);
    const id = String(note!.record!['id']);
    const update = (baseVersion: number) =>
      envelope('contact.update', cpsNote('SYN: corrected copy.'), { recordId: id, baseVersion });
    await commands([update(0)]);
    const queued = async (commandId: string) =>
      tenantQuery<{ reason: string }>(
        t.pool,
        t.agencyId,
        'SELECT reason FROM mobile.sync_exception WHERE command_id = $1',
        [commandId],
      );
    const alerts = async () =>
      (
        await api()
          .get('/api/v1/notifications?state=all')
          .set(await as('admin'))
          .expect(200)
      ).body.items.filter((n: { type: string }) => n.type === 'sync-conflict');
    // The product rule (the worker chooses): no alert.
    const plain = update(0);
    expect((await commands([plain]))[0]).toMatchObject({ result: 'conflict' });
    expect(await queued(plain.commandId)).toEqual([]);
    expect(await alerts()).toEqual([]);
    // The agency asks an administrator to review conflicts on the narrative.
    await overrideRule(api, as, ['configOne', 'configTwo'], {
      key: 'mobile.conflict-rules',
      payload: {
        key: 'mobile.conflict-rules',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['recordType', 'field'],
        outputs: ['action'],
        rules: [
          {
            id: 'narrative',
            when: [{ eq: 'contact' }, { eq: 'narrative' }],
            then: { action: 'alert-admin' },
          },
          {
            id: 'contact-notes',
            when: [{ eq: 'contact' }, { any: true }],
            then: { action: 'worker-chooses' },
          },
        ],
      },
    });
    const flagged = update(0);
    expect((await commands([flagged]))[0]).toMatchObject({
      result: 'conflict',
      error: { code: 'VERSION_CONFLICT' },
    });
    expect(await queued(flagged.commandId)).toEqual([{ reason: 'conflict' }]);
    const [alert] = await alerts();
    expect(alert).toMatchObject({
      recordId: null,
      subject: 'Sync conflict to review: contact note',
      body: expect.stringContaining('waits in the mobile exception queue'),
    });
    // The same command sent again is not queued or announced twice.
    await commands([flagged]);
    expect(await alerts()).toHaveLength(1);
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
    // Words with spaces: base64 never holds a space, while three letters can appear in it by chance.
    expect(queued!.item_encrypted).not.toContain('written offline');
  });

  it('C12: the case supervisor reads the queued copy and resolves it; the administrator sees the facts', async () => {
    const [inv] = await tenantQuery<{ supervisor_id: string }>(
      t.pool,
      t.agencyId,
      'SELECT supervisor_id FROM investigation.investigation WHERE id = $1',
      [s['investigation']],
    );
    const sup = Object.keys(t.users).find((u) => t.users[u]!.id === inv!.supervisor_id)!;
    const open = async (u: string) =>
      (
        await api()
          .get('/api/v1/mobile/admin/exceptions')
          .set(await as(u))
          .expect(200)
      ).body.items as { id: string; reason: string; caseId: string; readable: boolean; workerName: string }[];
    const mine = (await open(sup)).filter(
      (i) => i.reason === 'access-lost' && i.caseId === s['investigation'],
    );
    expect(mine).toHaveLength(1);
    const id = mine[0]!.id;
    expect(mine[0]).toMatchObject({ readable: true, workerName: expect.any(String) });
    // The administrator sees the facts, not the copy; a worker who supervises nothing sees nothing.
    expect((await open('admin')).find((i) => i.id === id)).toMatchObject({ readable: false });
    expect(await open('otherWorker')).toEqual([]);
    const asAdmin = await api()
      .get(`/api/v1/mobile/admin/exceptions/${id}`)
      .set(await as('admin'))
      .expect(200);
    expect(asAdmin.body.item).toBeNull();
    await api()
      .get(`/api/v1/mobile/admin/exceptions/${id}`)
      .set(await as('otherWorker'))
      .expect(404);
    const one = await api()
      .get(`/api/v1/mobile/admin/exceptions/${id}`)
      .set(await as(sup))
      .expect(200);
    expect(one.body.item).toMatchObject({
      type: 'contact.record',
      payload: { narrative: 'SYN: written offline after reassignment.' },
    });
    const [viewed] = await tenantQuery<{ n: number }>(
      t.pool,
      t.agencyId,
      "SELECT count(*)::int AS n FROM audit.audit_event WHERE action = 'mobile.exception-viewed' AND entity_id = $1",
      [id],
    );
    expect(viewed!.n).toBe(1);
    const done = await api()
      .post(`/api/v1/mobile/admin/exceptions/${id}/resolve`)
      .set(await as(sup))
      .send({ action: 'recorded', note: 'SYN: the new worker recorded the visit.' })
      .expect(200);
    expect(done.body).toMatchObject({ supervisorAction: 'recorded', resolvedAt: expect.any(String) });
    await api()
      .post(`/api/v1/mobile/admin/exceptions/${id}/resolve`)
      .set(await as(sup))
      .send({ action: 'filed' })
      .expect(422);
    expect((await open(sup)).map((i) => i.id)).not.toContain(id);
    const resolved = await api()
      .get('/api/v1/mobile/admin/exceptions?state=resolved')
      .set(await as(sup))
      .expect(200);
    expect(resolved.body.items.map((i: { id: string }) => i.id)).toContain(id);
  });
});
