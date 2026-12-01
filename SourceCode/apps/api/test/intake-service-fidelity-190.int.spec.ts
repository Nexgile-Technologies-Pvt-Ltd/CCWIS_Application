import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteFields, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 190 (WP4, intake and in-home service-case fidelity): ROH-18 the supervisor's Status
 * "Accepted" on approval; ROH-27 the intake's quick person cards on the service case (complete,
 * remove with supervisor approval); KIN-41 the kinship header Decision "Accepted"; KIN-49 the
 * three-item kinship closure checklist; KIN-40 the program change checklist; KIN-44 contact type
 * "Note"; SEN-44 the medical condition of a health record; KIN-32 deactivating a user hands their
 * cases on. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADMIN: [string, string][] = [
  ['platform.session.read', 'read'],
  ['platform.org-unit.manage', 'use'],
];

describe.skipIf(!url)('Increment 190: intake and service-case fidelity', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const reportView = async (id: string, who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const caseView = async (id: string, who = 'supervisor') =>
    (
      await api()
        .get(`/api/v1/casework/cases/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const submit = async (report: string) => {
    const version = (await reportView(report)).version;
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
  };
  const person = async (givenName: string, birthDate: string) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName, familyName: 'Fidelfield', birthDate })
        .expect(201)
    ).body.id as string;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        admin: ADMIN,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        supervisor2: ['casesup'],
        caseworker: ['caseworker'],
        admin: ['admin'],
      },
      { productDefaults: true, closureChecksRequired: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('ROH-18 and ROH-27: the approval records Status "Accepted"; quick cards go to the case', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    s['child'] = await person('Ellis', '2018-06-09');
    s['parent'] = await person('Dana', '1988-01-30');
    for (const [personId, roles] of [
      [s['child'], ['alleged-victim']],
      [s['parent'], ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    for (const familyName of ['Quickfield', 'Wrongfield'])
      await api()
        .post(`/api/v1/intake/reports/${report}/quick-persons`)
        .set(await as('intakeWorker'))
        .send({ givenName: 'SYN', familyName, age: 30, roles: ['other'] })
        .expect(201);
    const view = await reportView(report);
    expect(view.purposeFields.supervisorStatusTable).toBe('intake-supervisor-status');
    const victim = view.participants.find((p: { personId: string }) => p.personId === s['child']);
    const maltreator = view.participants.find((p: { personId: string }) => p.personId === s['parent']);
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
      .send({ victimParticipantId: victim.id, maltreatorParticipantId: maltreator.id, type: 'risk-of-harm' })
      .expect(201);
    await submit(report);
    const decide = async (body: object, status: number) => {
      const version = (await reportView(report, 'supervisor')).version;
      return api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String(version))
        .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, ...body })
        .expect(status);
    };
    await decide({ supervisorStatus: 'not-a-status' }, 422);
    // The list has one value ("Accepted"): it is recorded when none is sent.
    s['roh'] = (await decide({}, 201)).body.serviceCaseId;
    expect((await reportView(report, 'supervisor')).supervisorStatus).toBe('accepted');

    const cardsUrl = `/api/v1/casework/cases/${s['roh']}/quick-persons`;
    const cards = async () =>
      (
        await api()
          .get(cardsUrl)
          .set(await as('caseworker'))
          .expect(200)
      ).body as { id: string; familyName: string; status: string; personId: string | null }[];
    let list = await cards();
    expect(list.map((c) => [c.familyName, c.status])).toEqual([
      ['Quickfield', 'open'],
      ['Wrongfield', 'open'],
    ]);
    const [quick, wrong] = list;
    // Complete: the person found joins the case.
    s['uncle'] = await person('Quinn', '1990-02-02');
    await api()
      .post(`${cardsUrl}/${quick!.id}/complete`)
      .set(await as('supervisor'))
      .send({ personId: s['uncle'], roles: ['other'], personRole: 'other' })
      .expect(403);
    await api()
      .post(`${cardsUrl}/${quick!.id}/complete`)
      .set(await as('caseworker'))
      .send({ personId: s['uncle'], roles: ['other'], personRole: 'other' })
      .expect(201);
    expect((await caseView(s['roh']!)).members.map((m: { personId: string }) => m.personId)).toContain(
      s['uncle'],
    );
    // Remove: waits for the supervisor, who approves in the approval queue.
    await api()
      .post(`${cardsUrl}/${wrong!.id}/request-removal`)
      .set(await as('caseworker'))
      .send({ reason: 'SYN: the caller named a neighbour by mistake.' })
      .expect(201);
    list = await cards();
    expect(list.find((c) => c.id === wrong!.id)!.status).toBe('removal-requested');
    const approvals = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as { id: string; kind: string; version: number }[];
    const item = approvals.find((a) => a.kind === 'casework.quick-person-removal')!;
    expect(item).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'SYN review' })
      .expect(201);
    list = await cards();
    expect(list.map((c) => c.status)).toEqual(['completed', 'removed']);
    expect(list[0]!.personId).toBe(s['uncle']);
  });

  it('KIN-41, KIN-49, KIN-40, KIN-44: the kinship case header, checklists and the Note contact', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone', purpose: 'kinship-navigation' })
        .expect(201)
    ).body.id as string;
    s['kinChild'] = await person('Robin', '2016-05-05');
    s['kinCaregiver'] = await person('Sam', '1958-06-06');
    for (const [personId, roles] of [
      [s['kinChild'], ['child']],
      [s['kinCaregiver'], ['caregiver']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    let version = (await reportView(report)).version;
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(version))
      .send({
        reporterName: 'SYN Reporter',
        reporterRole: 'other-relative',
        narrative: 'SYN: a grandparent asks for help with school and benefits.',
        historyClearanceInfo: 'Not Available',
      })
      .expect(200);
    version = (await reportView(report)).version;
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(version))
      .send({ answers: { requestType: 'ir', irSubType: 'informal' } })
      .expect(200);
    await submit(report);
    version = (await reportView(report, 'supervisor')).version;
    const decided = await api()
      .post(`/api/v1/intake/reports/${report}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(version))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id })
      .expect(201);
    // Not a CPS purpose: no supervisor Status.
    expect((await reportView(report, 'supervisor')).supervisorStatus).toBeNull();
    s['kin'] = decided.body.serviceCaseId;
    const c = await caseView(s['kin']!, 'caseworker');
    expect(c).toMatchObject({ statusLabel: 'Open', openDecision: 'Accepted' });
    // The three CJAMS items only (Kinship suite r43).
    expect(c.closureChecks.map((x: { key: string }) => x.key)).toEqual([
      'no-open-custody',
      'assessments-decided',
      'persons-confirmed',
    ]);
    // An in-home (ROH) case keeps its own checklist with the service logs.
    expect((await caseView(s['roh']!)).closureChecks.map((x: { key: string }) => x.key)).toContain(
      'service-logs-complete',
    );
    const caseUrl = `/api/v1/casework/cases/${s['kin']}`;
    await api()
      .post(`${caseUrl}/service-logs`)
      .set(await as('caseworker'))
      .send({
        service: 'SYN support group',
        plannedStart: '2026-10-20',
        personIds: [s['kinCaregiver']],
        frequency: 'Weekly',
        duration: '1 hour',
        estimatedStart: '2026-10-20T15:00:00Z',
        estimatedEnd: '2026-10-28T15:00:00Z',
      })
      .expect(201);
    const program = (
      await api()
        .get(`${caseUrl}/program`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(program.checks).toEqual([
      expect.objectContaining({
        key: 'required-contact',
        label: 'Attempted or Completed Kinship Navigation Services Contact Note',
        met: false,
      }),
      expect.objectContaining({ key: 'service-logs-ended', met: false }),
    ]);
    // KIN-44: a contact of type "Note".
    await api()
      .post(`${caseUrl}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'note',
        purposes: ['kinship-navigation'],
        participantPersonIds: [s['kinCaregiver']],
        ...noteFields(new Date(Date.now() - 60_000).toISOString(), [s['kinCaregiver']!]),
        narrative: 'SYN: a note to the record about the caregiver.',
      })
      .expect(201);
  });

  it('SEN-44: a health record takes a CJAMS medical condition for children', async () => {
    const base = `/api/v1/persons/${s['child']}/sections/health`;
    await api()
      .post(base)
      .set(await as('caseworker'))
      .send({ type: 'condition', description: 'SYN screen', medicalCondition: 'not-a-condition' })
      .expect(422);
    await api()
      .post(base)
      .set(await as('caseworker'))
      .send({
        type: 'condition',
        description: 'SYN screen',
        medicalCondition: 'sen-positive-substance-screen',
      })
      .expect(201);
  });

  it('KIN-32: deactivating the worker leaves the case with the supervisor; a departed supervisor hands on', async () => {
    const staff = async () =>
      (
        await api()
          .get('/api/v1/users/staff')
          .set(await as('admin'))
          .expect(200)
      ).body as { id: string; version: number }[];
    const deactivate = async (user: string, status = 200) => {
      const u = (await staff()).find((x) => x.id === t.users[user]!.id)!;
      return api()
        .put(`/api/v1/users/${u.id}/status`)
        .set(await as('admin'))
        .set('If-Match', String(u.version))
        .send({ status: 'suspended' })
        .expect(status);
    };
    await api()
      .put(`/api/v1/users/${t.users['caseworker']!.id}/status`)
      .set(await as('supervisor'))
      .set('If-Match', '0')
      .send({ status: 'suspended' })
      .expect(403);
    const worker = await deactivate('caseworker');
    expect(worker.body.handedOn).toBe(2);
    for (const id of [s['kin']!, s['roh']!]) {
      const v = await caseView(id);
      expect(v.worker).toBeNull();
      expect(v.supervisor.id).toBe(t.users['supervisor']!.id);
      const family = v.assignments.find(
        (a: { responsibility: string; userId: string }) =>
          a.responsibility === 'family' && a.userId === t.users['caseworker']!.id,
      );
      if (family) expect(family).toMatchObject({ endReason: 'user-deactivated' });
    }
    // The supervisor leaves: the next available supervisor takes both cases.
    await deactivate('supervisor');
    const v = await caseView(s['kin']!, 'supervisor2');
    expect(v.supervisor.id).toBe(t.users['supervisor2']!.id);
    expect(
      (v.history as { action: string }[])
        .map((h) => h.action)
        .filter((a) => a === 'casework.case-user-deactivated'),
    ).toHaveLength(2);
  });
});
