import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { approvedRemoval, decide } from './oohc-flow.js';
import { draftNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 213 (C-1.1–C-1.3): the persons section of the CPS case and the service case. The groups
 * follow the product owner's definitions (an active program assignment and the person role decide
 * Active in household and Active others; no assignment and a collateral role make a Collateral;
 * everyone else is Inactive), the card facts come from the person record (person ID,
 * phones, current address), the quick person history logs who handled each card and when, and the
 * pop-ups read every program assignment and the removals on the cases the viewer may read.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
interface Card {
  personId: string;
  personNumber: string | null;
  group: string;
  headOfHousehold: boolean;
  phones: { value: string }[];
  address: string | null;
  programs: { programArea: string }[];
  programHistoryCount: number;
}
interface Section {
  referralAt: string;
  cards: Card[];
  quickPersonLog: { activity: string; familyName: string; userName: string; recordType: string }[];
}

describe.skipIf(!url)('Increment 213: persons section, person card and quick person history', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const get = async (path: string, who: string, status = 200) =>
    (
      await api()
        .get(`/api/v1/${path}`)
        .set(await as(who))
        .expect(status)
    ).body;
  const card = (sec: Section, personId: string) => sec.cards.find((c) => c.personId === personId)!;
  const reportView = (id: string, who = 'intakeWorker') => get(`intake/reports/${id}`, who);
  const decideReport = async (report: string, body: object) => {
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String((await reportView(report)).version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    return (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String((await reportView(report, 'supervisor')).version))
        .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, ...body })
        .expect(201)
    ).body;
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    // One listening server for the whole spec: requests made while another is in flight share it.
    await t.app.listen(0, '127.0.0.1');
    // The agency names its collateral roles (the product default names none).
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'person.collateral-roles',
      payload: {
        key: 'person.collateral-roles',
        version: 2,
        hitPolicy: 'FIRST',
        inputs: ['setting'],
        outputs: ['roles'],
        rules: [{ id: 'roles', when: [{ any: true }], then: { roles: 'other' } }],
      },
    });
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('CPS case: persons start active, head of household, card facts, the intake quick person', async () => {
    const { report, child, parent } = await draftNeglectReport(api, as, 'Cardfield');
    Object.assign(s, { child, parent });
    await api()
      .post(`/api/v1/intake/reports/${report}/quick-persons`)
      .set(await as('intakeWorker'))
      .send({ givenName: 'SYN', familyName: 'Quickcardfield', age: 40, roles: ['other'] })
      .expect(201);
    const view = await reportView(report);
    const parentRow = view.participants.find((p: { personId: string }) => p.personId === parent);
    await api()
      .put(`/api/v1/intake/reports/${report}/head-of-household`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.version))
      .send({ participantId: parentRow.id })
      .expect(200);
    for (const [section, body] of [
      ['contacts', { type: 'mobile', value: '555-0100', preferred: true }],
      [
        'addresses',
        {
          ...{ type: 'home', line1: '1 SYN Lane', city: 'SYN Town', state: 'MN', postalCode: '55101' },
          ...{ knownDanger: 'no', isCurrent: true },
        },
      ],
    ] as const)
      await api()
        .post(`/api/v1/persons/${child}/sections/${section}`)
        .set(await as('caseworker'))
        .send(body)
        .expect(201);
    s['inv'] = (await decideReport(report, { pathway: 'ir' })).investigationId;
    const sec = (await get(`investigation/cases/${s['inv']}/persons-section`, 'caseworker')) as Section;
    expect(sec.referralAt).toBeTruthy();
    expect(card(sec, child)).toMatchObject({
      group: 'household',
      headOfHousehold: false,
      phones: [{ value: '555-0100' }],
      address: expect.stringContaining('1 SYN Lane'),
    });
    expect(card(sec, child).personNumber).toBeTruthy();
    expect(card(sec, child).programs.length).toBe(1);
    expect(card(sec, parent)).toMatchObject({ group: 'household', headOfHousehold: true });
    expect(sec.quickPersonLog).toEqual([
      expect.objectContaining({
        activity: 'added',
        familyName: 'Quickcardfield',
        recordType: 'intake.report',
      }),
    ]);
    expect(sec.quickPersonLog[0]!.userName).toBeTruthy();
    // Only what the viewer may see: another worker cannot read the case's persons.
    await get(`investigation/cases/${s['inv']}/persons-section`, 'otherWorker', 403);
  }, 240_000);

  it('service case: everyone starts inactive; the removal makes the child active; pop-up data', async () => {
    const inv = `/api/v1/investigation/cases/${s['inv']}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: the child cannot stay home safely' })
      .expect(201);
    expect((await decide(api, as, 'investigation.case-request')).status).toBe(201);
    s['case'] = (await get(`investigation/cases/${s['inv']}`, 'caseworker')).connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    const section = async () =>
      (await get(`casework/cases/${s['case']}/persons-section`, 'caseworker')) as Section;
    let sec = await section();
    expect(card(sec, s['child']!).group).toBe('inactive');
    expect(card(sec, s['parent']!)).toMatchObject({ group: 'inactive', headOfHousehold: true });
    await approvedRemoval(api, as, s['case']!, s['child']!);
    sec = await section();
    expect(card(sec, s['child']!).group).toBe('household');
    expect(card(sec, s['parent']!).group).toBe('inactive');

    const history = await get(`persons/${s['child']}/program-history`, 'caseworker');
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(new Set(history.map((h: { recordType: string }) => h.recordType))).toEqual(
      new Set(['investigation.case', 'casework.service-case']),
    );
    const ooh = await get(`casework/persons/${s['child']}/out-of-home-history`, 'caseworker');
    expect(ooh.removals).toEqual([
      expect.objectContaining({ caseId: s['case'], manner: 'court-ordered', exitAt: null }),
    ]);
    expect(ooh.removals[0].caseNumber).toBeTruthy();
    // A worker who may not read the case sees none of its removals.
    expect((await get(`casework/persons/${s['child']}/out-of-home-history`, 'otherWorker')).removals).toEqual(
      [],
    );
    await get(`casework/cases/${s['case']}/persons-section`, 'otherWorker', 403);
  }, 240_000);

  it('quick person cards on a service case: the log, collateral, then active others', async () => {
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: 'Quicklogfield', birthDate })
          .expect(201)
      ).body.id as string;
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    const child = await person('Ellis', '2018-06-09');
    const parent = await person('Dana', '1988-01-30');
    for (const [personId, roles] of [
      [child, ['alleged-victim']],
      [parent, ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    for (const familyName of ['Keepfield', 'Dropfield'])
      await api()
        .post(`/api/v1/intake/reports/${report}/quick-persons`)
        .set(await as('intakeWorker'))
        .send({ givenName: 'SYN', familyName, age: 30, roles: ['other'] })
        .expect(201);
    const view = await reportView(report);
    const pid = (id: string) => view.participants.find((p: { personId: string }) => p.personId === id).id;
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.version))
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: '2026-10-01',
        reporterName: 'SYN Reporter',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative: the family is about to lose its housing; the child is not harmed.',
      })
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${report}/allegations`)
      .set(await as('intakeWorker'))
      .send({ victimParticipantId: pid(child), maltreatorParticipantId: pid(parent), type: 'risk-of-harm' })
      .expect(201);
    const roh = (await decideReport(report, {})).serviceCaseId as string;
    const cardsUrl = `/api/v1/casework/cases/${roh}/quick-persons`;
    const [keep, drop] = (await get(`casework/cases/${roh}/quick-persons`, 'caseworker')) as { id: string }[];
    const uncle = await person('Quinn', '1990-02-02');
    await api()
      .post(`${cardsUrl}/${keep!.id}/complete`)
      .set(await as('caseworker'))
      .send({ personId: uncle, roles: ['other'], personRole: 'other' })
      .expect(201);
    await api()
      .post(`${cardsUrl}/${drop!.id}/request-removal`)
      .set(await as('caseworker'))
      .send({ reason: 'SYN: the caller named a neighbour by mistake.' })
      .expect(201);
    expect((await decide(api, as, 'casework.quick-person-removal')).status).toBe(201);

    let sec = (await get(`casework/cases/${roh}/persons-section`, 'caseworker')) as Section;
    const log = sec.quickPersonLog.map((e) => `${e.recordType} ${e.activity} ${e.familyName}`);
    expect(log.sort()).toEqual(
      [
        'intake.report added Keepfield',
        'intake.report added Dropfield',
        'casework.service-case carried Keepfield',
        'casework.service-case carried Dropfield',
        'casework.service-case completed Keepfield',
        'casework.service-case removal-requested Dropfield',
        'casework.service-case removed Dropfield',
      ].sort(),
    );
    expect(sec.quickPersonLog[0]!.activity).toBe('removed');
    expect(sec.quickPersonLog.every((e) => e.userName.length > 0)).toBe(true);
    // A collateral role and no program assignment: Collateral; the parent added at intake: Inactive.
    expect(card(sec, uncle).group).toBe('collateral');
    expect(card(sec, parent).group).toBe('inactive');
    // An active program assignment wins over the collateral role; person role Other: Active others.
    await api()
      .post('/api/v1/person/program-assignments')
      .set(await as('caseworker'))
      .send({
        personId: uncle,
        recordType: 'casework.service-case',
        recordId: roh,
        programArea: 'in-home-services',
        subProgramArea: 'consolidated-services',
        startOn: new Date().toISOString().slice(0, 10),
      })
      .expect(201);
    sec = (await get(`casework/cases/${roh}/persons-section`, 'caseworker')) as Section;
    expect(card(sec, uncle)).toMatchObject({ group: 'others', programHistoryCount: 1 });
  }, 240_000);
});
