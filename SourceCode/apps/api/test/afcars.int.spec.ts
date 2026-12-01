import { AFCARS_MAPPING, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { removalVersion, screenedInNeglectReport } from './removal-flow.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';
import { EDUCATION_DETAILS } from './education-details.js';
import { household } from './provider-household.js';
import { checkRetiredReasons, checkXmlExport } from './afcars-xml-flow.js';

/**
 * Increment 31 exit criterion (45 CFR 1355.40–1355.47; decisions QA-1 to QA-3): the AFCARS data lead
 * generates the out-of-home care file for the current report period. Missing data is left blank and
 * reported, and unmapped codes are reported as invalid. The data lead fixes the source data and the
 * mapping (through a change package), regenerates, and sends the file. The director approves it.
 * Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
/** The report period that contains today (1355.43(a)). */
const periodStart = (() => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' })
    .format(new Date())
    .split('-')
    .map(Number);
  if (m! >= 10) return `${y}-10-01`;
  return m! >= 4 ? `${y}-04-01` : `${y! - 1}-10-01`;
})();

describe.skipIf(!url)('AFCARS out-of-home care file', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  const cw = async () => as('caseworker');
  const generate = async () =>
    (
      await api()
        .post('/api/v1/reporting/afcars/runs')
        .set(await as('dataLead'))
        .send({ periodStart })
        .expect(201)
    ).body;
  const run = async (id: string) =>
    (
      await api()
        .get(`/api/v1/reporting/afcars/runs/${id}`)
        .set(await as('dataLead'))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        qa: ROLE_GRANTS['qa']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        dataLead: ['qa'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-31', 'SYN Kin Home Maple', 'kin-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    s['investigation'] = opened.investigationId;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('investigation.case-request');
    s['case'] = (
      await api()
        .get(inv)
        .set(await cw())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['provider'] = '';
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          removedAt: ago(3),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
          environmentAtRemoval: 'parent',
        })
        .expect(201)
    ).body.id;
    // Increment 176: 'child-disability' left the CJAMS list; a removal recorded before still has it.
    await tenantQuery(t.pool, t.agencyId, 'UPDATE casework.removal_episode SET reasons = $1 WHERE id = $2', [
      ['neglect', 'child-disability'],
      s['removal'],
    ]);
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await approve('casework.removal');
    const provider = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body.find((p: { name: string }) => p.name === 'SYN Kin Home Maple').id;
    s['provider'] = provider;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await cw())
      .send({
        providerId: provider,
        setting: 'foster-family-relative',
        startAt: ago(2),
        location: 'in-state',
        justification: 'SYN: the relative home keeps the child with family.',
      })
      .expect(201);
    await approve('casework.placement');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('only the data lead generates; a period starts on 1 October or 1 April', async () => {
    await api()
      .post('/api/v1/reporting/afcars/runs')
      .set(await cw())
      .send({ periodStart })
      .expect(403);
    await api()
      .post('/api/v1/reporting/afcars/runs')
      .set(await as('dataLead'))
      .send({ periodStart: '2026-07-01' })
      .expect(422);
    // Increment 34: a placement out of the state names where; a transfer names the agency.
    const provider = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body.find((p: { name: string }) => p.name === 'SYN Kin Home Maple').id;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await cw())
      .send({
        providerId: provider,
        setting: 'foster-family-relative',
        startAt: ago(1),
        location: 'out-of-state',
      })
      .expect(422);
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/request-exit`)
      .set(await cw())
      .send({ exitAt: ago(0), exitReason: 'transfer' })
      .expect(422);
  });

  it('leaves missing data blank, reports it and unmapped codes, against the 10 percent standard', async () => {
    // Increment 33: an in-person visit in the child's home, and a phone call that is not a visit.
    for (const [type, inResidence] of [
      ['face-to-face', true],
      ['phone', false],
    ] as const)
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/contacts`)
        .set(await cw())
        .send({
          type,
          purpose: 'case-management',
          ...noteFields(new Date(Date.now() - 60_000).toISOString(), [s['child']!]),
          participantPersonIds: [s['child']],
          inResidence,
          narrative: 'SYN: saw the child at the relative home.',
        })
        .expect(201);
    const generated = await generate();
    s['first'] = generated.id;
    const r = await run(generated.id);
    expect(r).toMatchObject({ status: 'generated', recordCount: 1, meetsStandard: false });
    const [record] = r.records;
    expect(record.recordNumber).toMatch(/^[0-9A-F]{20}$/);
    expect(record.elements).toMatchObject({
      'b.2': null,
      'b.7': null,
      'b.18': 'no',
      d: [{ d4: ['Neglect'] }],
      e: [{ e2: 'yes', e3: 'Relative foster family home' }],
      f: [{ f1: 'Permanency plan not established' }],
      g: [{ g1: null, g3: 'Not applicable' }],
      // No sibling recorded; no reviews or permanency hearings yet; one in-person visit at home.
      'b.19': 0,
      'b.20': null,
      'f.3': [],
      'f.4': [],
      visits: [{ f6: "Child's residence" }],
    });
    // Increment 35: no ICWA inquiry yet, so (b)(3) is no and (b)(4)–(b)(5) are missing.
    expect(record.elements['b.3']).toBe('no');
    expect(record.errors.map((e: { element: string; kind: string }) => `${e.element}:${e.kind}`)).toEqual([
      'b.2:missing',
      'b.7:missing',
      'b.8:missing',
      'b.4:missing',
      'b.5:missing',
      'c.1:missing',
      'b.14:missing',
      'b.11:missing',
      'b.12:missing',
      'b.15:missing',
      'b.16:missing',
      'd.4:invalid',
      'd.5:missing',
      'd.6:missing',
      // Increment 56: neither foster family home has a household recorded yet.
      'e.7:missing',
      'e.7:missing',
    ]);
    const b2 = r.elementSummary.find((e: { element: string }) => e.element === 'b.2');
    expect(b2).toMatchObject({ applicable: 1, inError: 1, percent: 100, withinThreshold: false });
    expect(r.availableActions).toContain('submit');
  });

  it('after the source data and the mapping are fixed, the regenerated file meets the standard', async () => {
    const profile = (
      await api()
        .get(`/api/v1/persons/${s['child']}/profile`)
        .set(await cw())
        .expect(200)
    ).body;
    await api()
      .put(`/api/v1/persons/${s['child']}`)
      .set(await cw())
      .set('If-Match', String(profile.version))
      .send({
        givenName: profile.givenName,
        familyName: profile.familyName,
        birthDate: profile.birthDate,
        sex: 'f',
        races: ['white'],
        ethnicity: 'not-hispanic',
        priorAdoption: 'no',
        priorGuardianship: 'no',
      })
      .expect(200);
    // Increment 36: the current education record (enrollment, level, IEP).
    await api()
      .post(`/api/v1/persons/${s['child']}/sections/education`)
      .set(await cw())
      .send({ ...EDUCATION_DETAILS, school: 'SYN Elementary', iep: false })
      .expect(201);
    // Increment 37: the parent, recorded as the child's parent (born 1990).
    await api()
      .post(`/api/v1/investigation/cases/${s['investigation']}/relationships`)
      .set(await cw())
      .send({ personAId: s['parent'], personBId: s['child'], type: 'parent' })
      .expect(201);
    // Increment 35: the ICWA inquiry, with no reason to know.
    await api()
      .post(`/api/v1/icwa/children/${s['child']}/inquiries`)
      .set(await cw())
      .send({
        caseId: s['case'],
        askedOn: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()),
        respondent: 'parent',
        response: 'no-reason-to-know',
      })
      .expect(201);
    // Increment 34: sex trafficking before care and during the episode (1355.44(d)(5)–(d)(6)).
    const trafficking = async (status: number, body: object, version: number) =>
      api()
        .put(`/api/v1/casework/removals/${s['removal']}/trafficking`)
        .set({ ...(await cw()), 'If-Match': String(version) })
        .send(body)
        .expect(status);
    const version = await removalVersion(api, await cw(), s['case']!, s['removal']!);
    await trafficking(422, { before: 'no', inCare: 'yes', inCareReportDates: ['2099-01-01'] }, version);
    const none = { before: 'no', inCare: 'no' };
    const removal = (await trafficking(200, none, version)).body;
    // Increment 132 (F4 phase 1): a stale version is refused with 409.
    expect((await trafficking(409, none, removal.version - 1)).body.code).toBe('VERSION_CONFLICT');
    expect((await trafficking(200, none, removal.version)).body.version).toBe(removal.version + 1);
    // Q38-1 (increment 56): the provider interface sends the home's household; sex must be coded.
    // The provider product created the home above (version 0); it sends that version as If-Match.
    const sendHousehold = async (secondSex: string, status: number) =>
      api()
        .put(`/api/v1/provider/providers/${s['provider']}/household`)
        .set({ ...(await as('adminOne')), 'If-Match': '0' })
        .send(household(secondSex))
        .expect(status);
    await sendHousehold('x', 422);
    await sendHousehold('m', 200);
    await api()
      .put(`/api/v1/provider/providers/${s['provider']}/household`)
      .set({ ...(await cw()), 'If-Match': '1' })
      .send({ maritalStatus: null, members: [] })
      .expect(403);
    // QA-3: the data lead's mapping decision, through a governed change package.
    const table = AFCARS_MAPPING;
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'reporting.afcars-mapping',
      payload: {
        ...table,
        version: AFCARS_MAPPING.version + 1,
        rules: [
          ...table.rules,
          {
            id: 'd.4:child-disability',
            when: [{ eq: 'd.4' }, { eq: 'child-disability' }],
            then: { value: 'Diagnosed condition', fosterFamilyHome: '' },
          },
        ],
      },
    });
    const regenerated = await generate();
    const r = await run(regenerated.id);
    expect(r).toMatchObject({
      meetsStandard: true,
      recordCount: 1,
      rulesRef: expect.stringContaining(`reporting.afcars-mapping@v${AFCARS_MAPPING.version + 1}`),
    });
    expect(r.records[0].errors).toEqual([]);
    expect(r.records[0].elements).toMatchObject({
      'b.2': 'female',
      'b.7': { White: 'yes', Asian: 'no' },
      'b.8': 'no',
      d: [{ d4: ['Neglect', 'Diagnosed condition'] }],
      e: [
        {
          foster: {
            e7: 'Married couple',
            e8: 'Relative',
            parent1: {
              birth: '1980',
              tribal: 'no',
              race: { 'Black or African American': 'yes', White: 'yes', Asian: 'no' },
              ethnicity: 'no',
              sex: 'female',
            },
            parent2: { birth: '1978', tribal: 'unknown', sex: 'male' },
          },
        },
      ],
    });
    expect((await run(s['first']!)).status).toBe('superseded');
    s['second'] = regenerated.id;
  });

  it('the data lead sends the file and the director approves it for transmission', async () => {
    await api()
      .post(`/api/v1/reporting/afcars/runs/${s['second']}/transitions/submit`)
      .set(await as('dataLead'))
      .expect(201);
    await api()
      .post('/api/v1/reporting/afcars/runs')
      .set(await as('dataLead'))
      .send({ periodStart })
      .expect(422);
    await approve('reporting.afcars-run');
    expect((await run(s['second']!)).status).toBe('approved');
    await api()
      .get('/api/v1/reporting/afcars/runs')
      .set(await cw())
      .expect(403);
  });

  it('exports the approved file in the ACF XML format with the encrypted record number', async () => {
    const r = await run(s['second']!);
    await checkXmlExport(api, as, s['second']!, r.records[0].recordNumber, s['child']!);
  });

  it('lists removals still on a retired removal reason for the data lead (Q55-1)', async () => {
    const setReasons = (reasons: string[]) =>
      tenantQuery(t.pool, t.agencyId, 'UPDATE casework.removal_episode SET reasons = $1 WHERE id = $2', [
        reasons,
        s['removal'],
      ]).then(() => undefined);
    await checkRetiredReasons(api, as, setReasons, s['removal']!);
  });
});
