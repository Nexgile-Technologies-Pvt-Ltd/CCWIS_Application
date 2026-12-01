import { AFCARS_AGENCY, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';
import { checkInbound } from './interfaces-inbound-flow.js';

/**
 * Increment 166 (45 CFR 1355.52(e), 1355.53(a); engineering-standard §6.7): the adapter framework
 * through the API. The administrator configures the AFCARS file adapter (validated, If-Match,
 * audited); the director's approval freezes the approved AFCARS file and publishes the approval
 * for the worker; the exchange log lists messages with filters; a dead-lettered message is
 * replayed by the administrator; an inbound receipt is validated, staged and handed to reporting.
 * Every route refuses a role without its permission. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
export const INTERFACE_ADMIN: [string, 'read' | 'use'][] = [
  ...ADMIN_GRANTS,
  ['interfaces.adapter.read', 'read'],
  ['interfaces.adapter.manage', 'use'],
  ['interfaces.exchange.replay', 'use'],
];
const periodStart = (() => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' })
    .format(new Date())
    .split('-')
    .map(Number);
  if (m! >= 10) return `${y}-10-01`;
  return m! >= 4 ? `${y}-04-01` : `${y! - 1}-10-01`;
})();
const afcarsConfig = {
  enabled: true,
  trigger: 'event',
  everyMinutes: null,
  mappingVersion: 1,
  transport: 'file',
  endpointName: 'syn-drop',
  settings: { subfolder: 'afcars', writeManifest: true },
};

describe.skipIf(!url)('adapter framework (increment 166)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  beforeAll(async () => {
    t = (await startTenant(
      {
        admin: INTERFACE_ADMIN,
        qa: ROLE_GRANTS['qa']!,
        director: ROLE_GRANTS['director']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        partner: [['interfaces.inbound.submit', 'use']],
      },
      {
        adminOne: ['admin'],
        adminTwo: ['admin'],
        dataLead: ['qa'],
        director: ['director'],
        caseworker: ['caseworker'],
        partner: ['partner'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('refuses every route to a role without its permission', async () => {
    await api()
      .get('/api/v1/interfaces/adapters')
      .set(await as('caseworker'))
      .expect(403);
    await api()
      .get('/api/v1/interfaces/messages')
      .set(await as('partner'))
      .expect(403);
    await api()
      .put('/api/v1/interfaces/adapters/afcars-file/config')
      .set(await as('dataLead'))
      .set('If-Match', '0')
      .send(afcarsConfig)
      .expect(403);
    await api()
      .post('/api/v1/interfaces/messages/0199c000-0000-7000-8000-000000000166/replay')
      .set(await as('partner'))
      .set('If-Match', '1')
      .send({ reason: 'SYN' })
      .expect(403);
    await api()
      .post('/api/v1/interfaces/inbound/afcars-receipt')
      .set(await as('adminOne'))
      .send({ reference: 'SYN-1', body: {} })
      .expect(403);
  });

  it('lists the catalogue and validates a configuration: transport, settings, secrets, If-Match', async () => {
    const list = (
      await api()
        .get('/api/v1/interfaces/adapters')
        .set(await as('adminOne'))
        .expect(200)
    ).body;
    expect(list.map((a: { id: string }) => a.id)).toEqual(['afcars-file', 'afcars-receipt']);
    expect(list[0]).toMatchObject({ config: null, health: 'Disabled', direction: 'outbound' });
    const admin = await as('adminOne');
    const put = (body: object, ifMatch: string) =>
      api()
        .put('/api/v1/interfaces/adapters/afcars-file/config')
        .set(admin)
        .set('If-Match', ifMatch)
        .send(body);
    const bad = await put(
      {
        ...afcarsConfig,
        transport: 'sftp',
        endpointName: 'https://partner.example.test',
        settings: { url: 'x' },
      },
      '0',
    );
    expect(bad.status).toBe(422);
    expect(bad.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
      'endpointName',
      'settings.url',
      'transport',
    ]);
    await put(afcarsConfig, '').expect(422);
    const saved = (await put(afcarsConfig, '0').expect(200)).body;
    expect(saved).toMatchObject({ version: 1, enabled: true, transport: 'file', endpointName: 'syn-drop' });
    expect(saved.enabledAt).toBeTruthy();
    await put({ ...afcarsConfig, enabled: false }, '0').expect(409);
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_type = 'interfaces.adapter-config'`,
    );
    expect(audit.map((a) => a.action)).toEqual(['interfaces.adapter-config-created']);
    const after = (
      await api()
        .get('/api/v1/interfaces/adapters')
        .set(await as('adminOne'))
        .expect(200)
    ).body;
    expect(after[0]).toMatchObject({ health: 'Healthy', config: { version: 1 } });
  });

  it('approval freezes the approved AFCARS file and publishes the approval with its id', async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'reporting.afcars-agency',
      payload: {
        ...AFCARS_AGENCY,
        version: AFCARS_AGENCY.version + 1,
        rules: [
          { id: 'agency-code', when: [{ eq: 'agency-code' }], then: { value: '27' } },
          { id: 'local-agency', when: [{ eq: 'local-agency' }], then: { value: '27999' } },
        ],
      },
    });
    const run = (
      await api()
        .post('/api/v1/reporting/afcars/runs')
        .set(await as('dataLead'))
        .send({ periodStart })
        .expect(201)
    ).body;
    s['run'] = run.id;
    await api()
      .post(`/api/v1/reporting/afcars/runs/${run.id}/transitions/submit`)
      .set(await as('dataLead'))
      .expect(201);
    const item = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('director'))
        .expect(200)
    ).body.find((a: { kind: string }) => a.kind === 'reporting.afcars-run');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'SYN approve' })
      .expect(201);
    const [event] = await tenantQuery<{ payload: Record<string, unknown> }>(
      t.pool,
      t.agencyId,
      `SELECT payload FROM audit.outbox_event WHERE event_name = 'reporting.AfcarsRun.Approved.v1' AND aggregate_id = $1`,
      [run.id],
    );
    expect(event?.payload).toMatchObject({ runId: run.id, periodStart, fileId: expect.any(String) });
    const [file] = await tenantQuery<{ id: string; file_name: string; content: string; sha256: string }>(
      t.pool,
      t.agencyId,
      'SELECT id, file_name, content, sha256 FROM interfaces.outbound_file WHERE source_id = $1',
      [run.id],
    );
    expect(file?.id).toBe(event?.payload['fileId']);
    expect(file?.file_name).toMatch(/^AFCARS_OOH_27_\d{6}\.xml$/);
    expect(file?.content).toContain('<E1_title_iv_agency>27</E1_title_iv_agency>');
  });

  it('lists the exchange log with filters and replays a dead-lettered message, audited', async () => {
    const [m] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO interfaces.exchange_message (id, agency_id, adapter_id, direction, idempotency_key, status, attempts,
         dead_letter_reason, dead_lettered_at, mapping_version, transport, payload_sha256, created_by, updated_by, version)
       VALUES (gen_random_uuid(), $1, 'afcars-file', 'outbound', 'afcars-file:SYN-DEAD', 'dead-lettered', 5,
         'Failed 5 attempts; last: Error: synthetic', now(), 1, 'file', 'syn', $2, $2, 6) RETURNING id`,
      [t.agencyId, t.users['adminOne']!.id],
    );
    const list = (
      await api()
        .get('/api/v1/interfaces/messages?adapterId=afcars-file&status=dead-lettered&direction=outbound')
        .set(await as('adminOne'))
        .expect(200)
    ).body;
    expect(list.map((x: { id: string }) => x.id)).toEqual([m!.id]);
    expect(list[0]).toMatchObject({
      canReplay: true,
      payloadSha256: 'syn',
      deadLetterReason: expect.stringMatching(/^Failed 5/),
    });
    expect(Object.keys(list[0])).not.toContain('payload');
    await api()
      .get('/api/v1/interfaces/messages?direction=inbound&status=dead-lettered')
      .set(await as('adminOne'))
      .expect(200, []);
    await api()
      .get('/api/v1/interfaces/messages?status=lost')
      .set(await as('adminOne'))
      .expect(422);
    const health = (
      await api()
        .get('/api/v1/interfaces/adapters')
        .set(await as('adminOne'))
        .expect(200)
    ).body;
    expect(health[0].health).toBe('Failed');
    const admin = await as('adminOne');
    const replay = (version: string) =>
      api()
        .post(`/api/v1/interfaces/messages/${m!.id}/replay`)
        .set(admin)
        .set('If-Match', version)
        .send({ reason: 'SYN partner fixed' });
    await replay('5').expect(409);
    const replayed = (await replay('6').expect(201)).body;
    expect(replayed).toMatchObject({ status: 'pending', replayCount: 1, canReplay: false });
    await replay('7').expect(422);
    const detail = (
      await api()
        .get(`/api/v1/interfaces/messages/${m!.id}`)
        .set(await as('adminOne'))
        .expect(200)
    ).body;
    expect(detail).toMatchObject({ status: 'pending', attemptLog: [] });
    const audit = await tenantQuery<{ after: Record<string, unknown> }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'interfaces.message-replayed' AND entity_id = $1`,
      [m!.id],
    );
    expect(audit[0]?.after).toMatchObject({ reason: 'SYN partner fixed', replayCount: 1 });
  });

  it('validates, stages and hands an inbound receipt to reporting; refuses what does not match', async () => {
    await checkInbound(api, as, t, s['run']!);
  });
});
