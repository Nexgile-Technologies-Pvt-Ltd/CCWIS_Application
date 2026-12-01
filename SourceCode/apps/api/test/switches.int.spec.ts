import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 24: the policy switches decided on 9 October 2026 are agency configuration. Each test
 * checks the product default, then changes the decision table through a change package (two
 * administrators) and checks the new behaviour. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const READER: [string, 'read' | 'use'][] = [
  ['platform.session.read', 'read'],
  ['person.person.read', 'read'],
  ['person.person.use', 'use'],
  ['config.code-table.read', 'read'],
];

describe.skipIf(!url)('Agency switches (increment 24)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const admins = ['adminOne', 'adminTwo'] as const;
  const s: Record<string, string> = {};
  const decide = async (who: string, kind: string, status: number) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(status);
  };
  const caseView = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
        reader: READER,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
        reader: ['reader'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-S1', 'SYN Foster Home Spruce', 'foster-home', 'licensed', 3, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('Q10-1: intake sees health and income', async () => {
    const child = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName: 'Ari', familyName: 'Switchfield', birthDate: '2017-01-01' })
        .expect(201)
    ).body.id;
    const profile = (
      await api()
        .get(`/api/v1/persons/${child}/profile`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    expect(profile.sections.health.restricted).toBe(false);
  });

  it('Q10-3: a confidential address hides the configured fields, also from the person summary', async () => {
    const id = (
      await api()
        .post('/api/v1/persons')
        .set(await as('reader'))
        .send({ givenName: 'Bo', familyName: 'Switchfield', birthDate: '1990-01-01' })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/persons/${id}/sections/addresses`)
      .set(await as('reader'))
      .send({
        type: 'home',
        line1: '9 SYN Hidden Road',
        city: 'SYN City',
        county: 'hennepin',
        state: 'MN',
        postalCode: '55401',
        knownDanger: 'unknown',
        confidential: true,
      })
      .expect(201);
    const address = async () =>
      (
        await api()
          .get(`/api/v1/persons/${id}/profile`)
          .set(await as('reader'))
          .expect(200)
      ).body.sections.addresses.items[0];
    expect(await address()).toMatchObject({
      line1: 'Confidential address',
      city: null,
      county: 'hennepin',
    });
    const [summary] = await tenantQuery<{ address_line: string; city: string | null }>(
      t.pool,
      t.agencyId,
      'SELECT address_line, city FROM person.person WHERE id = $1',
      [id],
    );
    expect(summary).toEqual({ address_line: 'Confidential address', city: null });
    await overrideRule(api, as, admins, {
      key: 'person.confidential-address',
      payload: {
        key: 'person.confidential-address',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['field'],
        outputs: ['hidden'],
        rules: [
          { id: 'state', when: [{ eq: 'state' }], then: { hidden: false } },
          { id: 'all-else', when: [{ any: true }], then: { hidden: true } },
        ],
      },
    });
    expect(await address()).toMatchObject({ line1: 'Confidential address', city: null, county: null });
  });

  it('Q9-2: the after-hours rule covers placement approvals when the agency lists them', async () => {
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    const cw = await as('caseworker');
    await api().post(`${inv}/transitions/accept`).set(cw).expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(cw)
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await decide('director', 'investigation.case-request', 201);
    s['case'] = (await api().get(inv).set(cw).expect(200)).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(cw)
        .send({
          childPersonId: s['child'],
          removedAt: ago(30),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api().post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`).set(cw).expect(201);
    await decide('director', 'casework.removal', 201);
    // Never office hours, and the rule now covers placements.
    await overrideRule(api, as, admins, {
      key: 'casework.office-hours',
      payload: {
        key: 'casework.office-hours',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['weekday', 'hour'],
        outputs: ['officeHours'],
        rules: [{ id: 'never', when: [{ any: true }, { any: true }], then: { officeHours: false } }],
      },
    });
    await overrideRule(api, as, admins, {
      key: 'casework.after-hours-approvals',
      payload: {
        key: 'casework.after-hours-approvals',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['kind'],
        outputs: ['applies'],
        rules: [{ id: 'all', when: [{ any: true }], then: { applies: true } }],
      },
    });
    const provider = (await api().get('/api/v1/provider/providers').set(cw).expect(200)).body.find(
      (p: { name: string }) => p.name === 'SYN Foster Home Spruce',
    ).id;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(cw)
      .send({
        providerId: provider,
        setting: 'foster-family-non-relative',
        startAt: ago(20),
        justification: 'SYN: no relative could be reached that night.',
      })
      .expect(201);
    await decide('supervisor', 'casework.placement', 403);
    await decide('director', 'casework.placement', 201);
  });

  it('Q18-1 and Q18-3: video visits count when configured; the missing-visit flag from the configured day', async () => {
    const visits = async () =>
      (
        await api()
          .get(`/api/v1/casework/cases/${s['case']}/contacts`)
          .set(await as('caseworker'))
          .expect(200)
      ).body.visits[0];
    // The product default flags a missing visit from the 20th of the month (agency time), so the
    // first check depends on today's date.
    const dayOfMonth = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', day: 'numeric' }).format(new Date()),
    );
    expect(await visits()).toMatchObject({ visitedThisMonth: false, alert: dayOfMonth >= 20 });
    await overrideRule(api, as, admins, {
      key: 'casework.visit-alert',
      payload: {
        key: 'casework.visit-alert',
        version: 2,
        hitPolicy: 'UNIQUE',
        inputs: ['setting'],
        outputs: ['value'],
        rules: [{ id: 'alert-day', when: [{ eq: 'alert-day' }], then: { value: 1 } }],
      },
    });
    expect((await visits()).alert).toBe(true);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'video',
        purpose: 'caseworker-visit',
        participantPersonIds: [s['child']],
        ...noteFields(ago(0.1), [s['child']!]),
        narrative: 'SYN: video call with the child.',
      })
      .expect(201);
    expect(await visits()).toMatchObject({ visitedThisMonth: false, alert: true });
    await overrideRule(api, as, admins, {
      key: 'casework.contact-visit',
      payload: {
        key: 'casework.contact-visit',
        version: 3,
        hitPolicy: 'FIRST',
        inputs: ['type'],
        outputs: ['countsAsVisit'],
        rules: [
          {
            id: 'in-person',
            when: [{ in: ['face-to-face', 'home-visit', 'video'] }],
            then: { countsAsVisit: true },
          },
          { id: 'other', when: [{ any: true }], then: { countsAsVisit: false } },
        ],
      },
    });
    expect(await visits()).toMatchObject({ visitedThisMonth: true, alert: false });
  });

  it('Q9-1: ending a runaway closes the report timer when configured', async () => {
    const reportTimers = async () =>
      (await caseView()).timers.filter((x: { label: string }) =>
        x.label.startsWith('Report the missing child'),
      );
    const runaway = async () =>
      (
        await api()
          .post(`/api/v1/casework/removals/${s['removal']}/living-arrangements`)
          .set(await as('caseworker'))
          .send({ type: 'runaway', startAt: ago(3) })
          .expect(201)
      ).body.id as string;
    const end = async (id: string) =>
      api()
        .post(`/api/v1/casework/living-arrangements/${id}/end`)
        .set(await as('caseworker'))
        .send({ endAt: ago(1) })
        .expect(201);
    await end(await runaway());
    expect(await reportTimers()).toHaveLength(1);
    await overrideRule(api, as, admins, {
      key: 'casework.living-arrangement',
      payload: {
        key: 'casework.living-arrangement',
        version: 4,
        hitPolicy: 'FIRST',
        inputs: ['type'],
        outputs: ['reportHours', 'reportLabel', 'healthRecordType', 'endClosesReport'],
        rules: [
          {
            id: 'runaway',
            when: [{ eq: 'runaway' }],
            then: {
              reportHours: 24,
              reportLabel: 'Report the missing child to law enforcement and the clearinghouse',
              healthRecordType: '',
              endClosesReport: true,
            },
          },
          {
            id: 'other',
            when: [{ any: true }],
            then: { reportHours: 0, reportLabel: '', healthRecordType: '', endClosesReport: false },
          },
        ],
      },
    });
    await end(await runaway());
    expect(await reportTimers()).toHaveLength(1);
  });
  it('Q20-1: a living arrangement waits for the supervisor when the agency configures it', async () => {
    await overrideRule(api, as, admins, {
      key: 'casework.living-arrangement',
      payload: {
        key: 'casework.living-arrangement',
        version: 5,
        hitPolicy: 'FIRST',
        inputs: ['type'],
        outputs: ['reportHours', 'reportLabel', 'healthRecordType', 'endClosesReport', 'needsApproval'],
        rules: [
          {
            id: 'hospital',
            when: [{ eq: 'hospital' }],
            then: {
              reportHours: 0,
              reportLabel: '',
              healthRecordType: 'hospitalization',
              endClosesReport: false,
              needsApproval: true,
            },
          },
          {
            id: 'other',
            when: [{ any: true }],
            then: {
              reportHours: 0,
              reportLabel: '',
              healthRecordType: '',
              endClosesReport: false,
              needsApproval: false,
            },
          },
        ],
      },
    });
    const health = async () =>
      (
        await api()
          .get(`/api/v1/persons/${s['child']}/profile`)
          .set(await as('supervisor'))
          .expect(200)
      ).body.sections.health.items as unknown[];
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/living-arrangements`)
      .set(await as('caseworker'))
      .send({ type: 'hospital', startAt: ago(0.5), note: 'SYN: observation overnight.' })
      .expect(201);
    const stay = async () =>
      (await caseView()).removals[0].livingArrangements.find((a: { type: string }) => a.type === 'hospital');
    expect((await stay()).status).toBe('submitted');
    expect(await health()).toHaveLength(0);
    // Increment 176: the earlier runaway also waits for the supervisor (approval on by default).
    for (let i = 0; i < 3 && (await stay()).status === 'submitted'; i++)
      await decide('supervisor', 'casework.living-arrangement', 201);
    expect((await stay()).status).toBe('active');
    expect(await health()).toHaveLength(1);
  });
});
