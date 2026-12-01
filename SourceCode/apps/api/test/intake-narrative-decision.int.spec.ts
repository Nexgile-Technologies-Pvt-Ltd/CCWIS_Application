import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 148 (CJAMS intake Narrative and Decision tabs, video fidelity 2026-11-01): the CJAMS
 * communication list, the rich-text narrative and its last-updated time, the required History
 * Clearance Information (CPS and RFS), the anonymous reporter for CPS only, the jurisdiction list,
 * and the Decision grid (one row per sub-type, the worker's recommendation and status). Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Intake narrative and decision (CJAMS fidelity)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const view = async (id: string) =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
  const patch = async (id: string, body: object, expected = 200) => {
    const version = String((await view(id)).version);
    return api()
      .patch(`/api/v1/intake/reports/${id}`)
      .set(await as('intakeWorker'))
      .set('If-Match', version)
      .send(body)
      .expect(expected);
  };
  const create = async (body: object) =>
    (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send(body)
        .expect(201)
    ).body.id as string;
  const check = (v: { submitChecks: { key: string; met: boolean }[] }, key: string) =>
    v.submitChecks.find((c) => c.key === key);

  beforeAll(async () => {
    t = (await startTenant(
      { admin: ADMIN, intake: ROLE_GRANTS['intake']!, casesup: ROLE_GRANTS['casesup']! },
      { admin: ['admin'], intakeWorker: ['intake'], supervisor: ['casesup'] },
      { productDefaults: true, historyClearanceRequired: true },
    )) as T;
    const add = async (name: string, level: string, parentId: string | null) =>
      (
        await api()
          .post('/api/v1/org-units')
          .set(await as('admin'))
          .send({ name, level, parentId })
          .expect(201)
      ).body.id as string;
    const state = await add('SYN State', 'state', null);
    const region = await add('SYN Region', 'region', state);
    await add('SYN North County', 'county', region);
    await add('SYN South County', 'county', region);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('offers the CJAMS communication values and still names a retired one', async () => {
    const codes = (
      await api()
        .get('/api/v1/config/code-tables/report-channel/values')
        .set(await as('intakeWorker'))
        .expect(200)
    ).body.map((c: { label: string }) => c.label);
    // Increment 173: the eleven CJAMS values.
    expect(codes).toEqual([
      'E-mail',
      'Face to Face',
      'Fax',
      'Hand Delivered',
      'Other',
      'Phone',
      'Portal',
      'Postal Mail',
      'ROA',
      'Social Media',
      'Uniform Incident Report',
    ]);
    await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'walk-in' })
      .expect(422);
    const id = await create({ channel: 'hand-delivered' });
    expect((await view(id)).channelLabel).toBe('Hand Delivered');
    // A report saved with a value from before the change keeps its label (synthetic retired row).
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO config.code_value (id, agency_id, table_key, value_key, label, effective_from, effective_to, source_version_id, created_by, updated_by)
       SELECT gen_random_uuid(), agency_id, table_key, 'walk-in', 'Walk-in', '2020-01-01', '2020-01-02', source_version_id, created_by, updated_by
         FROM config.code_value WHERE table_key = 'report-channel' AND value_key = 'phone' LIMIT 1`,
    );
    await tenantQuery(t.pool, t.agencyId, `UPDATE intake.report SET channel = 'walk-in' WHERE id = $1`, [id]);
    expect((await view(id)).channelLabel).toBe('Walk-in');
  });

  it('CPS: rich-text narrative, last-updated time, required history clearance, jurisdiction list', async () => {
    const id = await create({ channel: 'email' });
    let v = await view(id);
    expect(v.purposeFields).toMatchObject({ anonymousReporter: true, historyClearanceRequired: true });
    expect(v.jurisdictions).toEqual(['SYN North County', 'SYN South County']);
    expect(v.createdAt).toBeTruthy();
    expect(check(v, 'history-clearance-recorded')).toMatchObject({ met: false });

    await patch(id, {
      narrativeHtml:
        '<h1>SYN</h1><p onclick="x()"><b>Bold</b> <i>it</i> <u>u</u> <s>s</s></p><script>bad()</script>',
    });
    v = await view(id);
    expect(v.narrativeHtml).toBe('<h1>SYN</h1><p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s></p>');
    expect(v.narrative).toBe('SYN\nBold it u s');
    const stamped = v.narrativeUpdatedAt as string;
    expect(stamped).toBeTruthy();
    // Saving the step again without changing the narrative keeps the time.
    await patch(id, { narrativeHtml: v.narrativeHtml, incidentLocation: 'SYN home' });
    expect((await view(id)).narrativeUpdatedAt).toBe(stamped);

    await patch(id, { historyClearanceInfo: '<p>SYN prior: none found</p>' });
    v = await view(id);
    expect(v.historyClearanceInfo).toBe('<p>SYN prior: none found</p>');
    expect(check(v, 'history-clearance-recorded')).toMatchObject({ met: true });
    await patch(id, { historyClearanceInfo: '<p> </p>' });
    expect(check(await view(id), 'history-clearance-recorded')).toMatchObject({ met: false });

    await patch(id, { county: 'SYN South County', anonymous: true });
    expect((await view(id)).county).toBe('SYN South County');
    await patch(id, { county: 'SYN Elsewhere' }, 422);
  });

  it('RFS: no anonymous reporter, history clearance required, basis and services optional, one decision row per request type', async () => {
    const id = await create({ channel: 'face-to-face', purpose: 'request-for-services' });
    let v = await view(id);
    expect(v.purposeFields).toMatchObject({ anonymousReporter: false, historyClearanceRequired: true });
    await patch(id, { anonymous: true }, 422);
    const person = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName: 'Synparent', familyName: 'Decisionfield', birthDate: '1988-03-03' })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/intake/reports/${id}/participants`)
      .set(await as('intakeWorker'))
      .send({ personId: person, roles: ['parent'], personRole: 'in-household' })
      .expect(201);
    await patch(id, { narrativeHtml: '<p>SYN: the family asks for support.</p>' });
    // The CJAMS RFS intake has no basis or services fields: the request types are enough.
    const narrated = String((await view(id)).version);
    await api()
      .put(`/api/v1/intake/reports/${id}/details`)
      .set({ ...(await as('intakeWorker')), 'If-Match': narrated })
      .send({
        answers: {
          rfsTypes: ['in-home-services', 'icama'],
          inHomeSubtypes: ['services-to-family-and-children'],
        },
      })
      .expect(200);
    v = await view(id);
    expect(v.decisionRows).toEqual([
      { subType: 'in-home-services', codeTable: 'rfs-type', recommendation: null },
      { subType: 'icama', codeTable: 'rfs-type', recommendation: null },
    ]);
    expect(check(v, 'details-recorded')).toMatchObject({ met: true });
    const submit = async (body: object, expected: number) => {
      const version = String((await view(id)).version);
      return api()
        .post(`/api/v1/intake/reports/${id}/transitions/submit`)
        .set(await as('intakeWorker'))
        .set('If-Match', version)
        .send({ supervisorId: t.users['supervisor']!.id, ...body })
        .expect(expected);
    };
    // History clearance is still missing.
    await submit({ workerStatus: 'review' }, 422);
    await patch(id, { historyClearanceInfo: '<p>SYN: no prior history.</p>' });
    await submit({ workerStatus: 'review', intakeRecommendations: { icpc: 'screen-in' } }, 422);
    await submit({ workerStatus: 'pending', intakeRecommendations: { icama: 'screen-in' } }, 422);
    await submit(
      {
        workerStatus: 'review',
        intakeRecommendations: { 'in-home-services': 'screen-in', icama: 'screen-out' },
      },
      201,
    );
    v = await view(id);
    expect(v).toMatchObject({ status: 'pending-approval', workerStatus: 'review' });
    expect(v.decisionRows).toEqual([
      { subType: 'in-home-services', codeTable: 'rfs-type', recommendation: 'screen-in' },
      { subType: 'icama', codeTable: 'rfs-type', recommendation: 'screen-out' },
    ]);
    // Submitted: the report is locked for the worker (the video does not show editing after submit).
    await patch(id, { narrativeHtml: '<p>SYN change</p>' }, 422);
  });

  it('CPS: the decision row is the response type the screening gives', async () => {
    const id = await create({ channel: 'phone' });
    const v = await view(id);
    expect(v.decisionRows).toEqual([
      { subType: v.screening.pathway, codeTable: 'case-pathway', recommendation: null },
    ]);
  });
});
