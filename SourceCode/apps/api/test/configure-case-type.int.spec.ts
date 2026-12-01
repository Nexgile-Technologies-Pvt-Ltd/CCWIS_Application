import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Sprint 1 exit criterion (phase 5 §2.2, milestone M1): an administrator configures a case type
 * end to end (code table, form, workflow, role, case type) through a change package with
 * second-person approval, and promotes it. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

const ADMIN_GRANTS: [string, string][] = [
  ['platform.session.read', 'read'],
  ['config.change-package.read', 'use'],
  ['config.change-package.author', 'use'],
  ['config.change-package.approve', 'use'],
  ['config.change-package.promote', 'use'],
  ['config.code-table.read', 'read'],
];

const codeTable = {
  type: 'code-table',
  key: 'synthetic.reporter-relationship',
  payload: {
    label: 'Reporter relationship',
    values: [
      { key: 'teacher', label: 'Teacher', federalMapping: { ncands: 'SYN-01' } },
      { key: 'neighbour', label: 'Neighbour' },
    ],
  },
};
const form = {
  type: 'form',
  key: 'synthetic.reporter',
  payload: {
    key: 'synthetic.reporter',
    version: 1,
    sections: [
      {
        key: 'reporter',
        label: 'Reporter',
        fields: [
          { key: 'name', label: 'Reporter name', type: 'text', required: true },
          {
            key: 'relationship',
            label: 'Relationship',
            type: 'select',
            codeTable: 'synthetic.reporter-relationship',
          },
        ],
      },
    ],
  },
};
const workflow = {
  type: 'workflow',
  key: 'synthetic.intake',
  payload: {
    key: 'synthetic.intake',
    version: 1,
    initial: 'received',
    states: [
      { key: 'received', label: 'Report received' },
      { key: 'screened', label: 'Screened', terminal: true },
    ],
    transitions: [
      { action: 'screen', from: ['received'], to: 'screened', approval: { approverRoles: ['casesup'] } },
    ],
  },
};
const role = {
  type: 'role',
  key: 'synthetic-screener',
  payload: {
    name: 'SYN Screener',
    permissions: [
      { key: 'platform.session.read', level: 'read' },
      { key: 'config.code-table.read', level: 'read' },
    ],
  },
};
const caseType = {
  type: 'case-type',
  key: 'synthetic-cps',
  payload: {
    label: 'SYN CPS',
    program: 'CPS',
    workflowKey: 'synthetic.intake',
    formKeys: ['synthetic.reporter'],
    codeTableKeys: ['synthetic.reporter-relationship'],
  },
};

describe.skipIf(!url)('administrator configures a case type end to end', () => {
  let t: TestTenant & { users: Record<string, SyntheticUser> };
  const as = async (user: string) => ({ Authorization: `Bearer ${await t.token(t.users[user]!)}` });
  const api = () => request(t.app.getHttpServer());
  let packageId = '';
  let version = 0;

  beforeAll(async () => {
    t = await startTenant(
      { admin: ADMIN_GRANTS, intake: [['platform.session.read', 'read']] },
      { adminOne: ['admin'], adminTwo: ['admin'], intakeWorker: ['intake'] },
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('refuses requests without a session (401) and without permission (403)', async () => {
    await api().get('/api/v1/config/change-packages').expect(401);
    const res = await api()
      .get('/api/v1/config/change-packages')
      .set(await as('intakeWorker'))
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('lets an administrator draft a package with five configuration objects', async () => {
    const created = await api()
      .post('/api/v1/config/change-packages')
      .set(await as('adminOne'))
      .send({ title: 'SYN case type: CPS' })
      .expect(201);
    packageId = created.body.id;
    for (const item of [codeTable, form, workflow, role, caseType]) {
      const res = await api()
        .post(`/api/v1/config/change-packages/${packageId}/versions`)
        .set(await as('adminOne'))
        .send(item)
        .expect(201);
      version = res.body.version;
    }
    const pkg = await api()
      .get(`/api/v1/config/change-packages/${packageId}`)
      .set(await as('adminOne'))
      .expect(200);
    expect(pkg.body.versions.map((v: { key: string }) => v.key)).toHaveLength(5);
    expect(pkg.body.availableActions).toContain('submit');
  });

  it('rejects an invalid payload with field details (422)', async () => {
    const bad = {
      type: 'workflow',
      key: 'synthetic.broken',
      payload: { ...workflow.payload, initial: 'nowhere' },
    };
    const res = await api()
      .post(`/api/v1/config/change-packages/${packageId}/versions`)
      .set(await as('adminOne'))
      .send(bad)
      .expect(422);
    expect(res.body.details.length).toBeGreaterThan(0);
  });

  it('requires the current version on commands (409 when stale)', async () => {
    await api()
      .post(`/api/v1/config/change-packages/${packageId}/transitions/submit`)
      .set(await as('adminOne'))
      .set('If-Match', String(version - 1))
      .expect(409);
  });

  it('submits, then refuses self-approval (PR3)', async () => {
    const submitted = await api()
      .post(`/api/v1/config/change-packages/${packageId}/transitions/submit`)
      .set(await as('adminOne'))
      .set('If-Match', String(version))
      .expect(201);
    version = submitted.body.version;
    expect(submitted.body.status).toBe('submitted');
    expect(submitted.body.availableActions).not.toContain('approve');
    await api()
      .post(`/api/v1/config/change-packages/${packageId}/transitions/approve`)
      .set(await as('adminOne'))
      .set('If-Match', String(version))
      .expect(403);
  });

  it('a second administrator approves and the package is promoted', async () => {
    const approved = await api()
      .post(`/api/v1/config/change-packages/${packageId}/transitions/approve`)
      .set(await as('adminTwo'))
      .set('If-Match', String(version))
      .send({ note: 'Checked against the synthetic test plan' })
      .expect(201);
    expect(approved.body.approvedBy).toBe(t.users['adminTwo']!.id);
    const promoted = await api()
      .post(`/api/v1/config/change-packages/${packageId}/transitions/promote`)
      .set(await as('adminOne'))
      .set('If-Match', String(approved.body.version))
      .expect(201);
    expect(promoted.body.status).toBe('promoted');
    expect(promoted.body.versions.every((v: { status: string }) => v.status === 'effective')).toBe(true);
  });

  it('makes the configuration effective: code values, role grants, audit and outbox', async () => {
    const values = await api()
      .get('/api/v1/config/code-tables/synthetic.reporter-relationship/values')
      .set(await as('adminOne'))
      .expect(200);
    expect(values.body.map((v: { key: string }) => v.key)).toEqual(['teacher', 'neighbour']);
    expect(values.body[0].federalMapping).toEqual({ ncands: 'SYN-01' });
    const grants = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT p.permission_key, p.level FROM authz.role r JOIN authz.role_permission p ON p.role_id = r.id WHERE r.key = 'synthetic-screener' ORDER BY 1`,
    );
    expect(grants).toEqual([
      { permission_key: 'config.code-table.read', level: 'read' },
      { permission_key: 'platform.session.read', level: 'read' },
    ]);
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 ORDER BY seq`,
      [packageId],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'change-package.created',
      'change-package.submit',
      'change-package.approve',
      'change-package.promote',
    ]);
    const outbox = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      `SELECT event_name FROM audit.outbox_event WHERE aggregate_id = $1 ORDER BY seq`,
      [packageId],
    );
    expect(outbox.map((o) => o.event_name)).toEqual([
      'config.ChangePackage.Submitted.v1',
      'config.ChangePackage.Approved.v1',
      'config.ChangePackage.Promoted.v1',
    ]);
  });

  it('refuses to submit a package whose references do not resolve', async () => {
    const pkg = await api()
      .post('/api/v1/config/change-packages')
      .set(await as('adminOne'))
      .send({ title: 'SYN dangling' })
      .expect(201);
    const dangling = {
      type: 'case-type',
      key: 'synthetic-dangling',
      payload: { ...caseType.payload, workflowKey: 'synthetic.missing' },
    };
    const added = await api()
      .post(`/api/v1/config/change-packages/${pkg.body.id}/versions`)
      .set(await as('adminOne'))
      .send(dangling)
      .expect(201);
    const res = await api()
      .post(`/api/v1/config/change-packages/${pkg.body.id}/transitions/submit`)
      .set(await as('adminOne'))
      .set('If-Match', String(added.body.version))
      .expect(422);
    expect(res.body.details[0].code).toBe('REFERENCE_MISSING');
  });
});
