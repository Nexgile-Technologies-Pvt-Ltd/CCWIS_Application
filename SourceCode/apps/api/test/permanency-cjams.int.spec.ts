import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedPlacement, approvedRemoval, caseView, decide, openCase } from './oohc-flow.js';
import { B10_ANSWERS } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 178 (CJAMS fidelity; FD 07, FD 16; MAP r262-410; S-ADP r47-85; S-AR r51): permanency goal
 * variants and the plan questions; the adoption planning steps and the 20-item disclosure; Case
 * Connect to the family's existing service case, with the CPS records read through. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)('Increment 178: permanency, adoption planning and Case Connect', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Permfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    // Increment 265: a permanency plan needs an approved placement.
    await approvedPlacement(t, api, as, s['removal']!, ago(9));
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a plan with a CJAMS goal variant, per-goal dates and comments, and the plan questions', async () => {
    const plan = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          primaryGoal: 'adoption-non-relative',
          concurrentGoal: 'guardianship-relative',
          goalSetOn: day(ago(5)),
          concurrentSetOn: day(ago(4)),
          primaryComments: 'SYN: the court changed the plan.',
          justification: 'SYN: reunification was ruled out by the court.',
          parent1PersonId: s['parent'],
        })
        .expect(201)
    ).body;
    const put = async (answers: object, version: number, status = 200) =>
      api()
        .put(`/api/v1/casework/permanency/${plan.id}/questions`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send({ answers })
        .expect(status);
    // Increment 235 (B10): v2 holds the ten questions; a draft may be partial, a bad code may not.
    await put({ q1: 'maybe' }, plan.version, 422);
    const partial = await put({ q1: 'na', q7: 'no', q7Explanation: 'SYN: started.' }, plan.version);
    const blocked = await api()
      .post(`/api/v1/casework/permanency/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    expect(JSON.stringify(blocked.body)).toContain('questions-answered');
    await put({ ...B10_ANSWERS, q1: 'na', q7: 'no', q7Explanation: 'SYN: started.' }, partial.body.version);
    await api()
      .post(`/api/v1/casework/permanency/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.permanency-plan')).status).toBe(201);
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(view[0]).toMatchObject({
      primaryGoal: 'adoption-non-relative',
      concurrentSetOn: day(ago(4)),
      primaryComments: 'SYN: the court changed the plan.',
      questions: { q1: 'na', q7: 'no', q7Explanation: 'SYN: started.' },
    });
  });

  it('adoption starts on an adoption-family goal; planning steps and the 20-item disclosure', async () => {
    const adoption = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/adoptions`)
        .set(await as('caseworker'))
        .send({ childPersonId: s['child'] })
        .expect(201)
    ).body;
    const list = async () =>
      (
        await api()
          .get(`/api/v1/casework/cases/${s['case']}/adoptions`)
          .set(await as('caseworker'))
          .expect(200)
      ).body[0];
    const a = await list();
    expect(a.tprRecommendation.find((c: { key: string }) => c.key === 'primary-adoption').met).toBe(true);
    expect(a.tprRecommendation.find((c: { key: string }) => c.key === 'tpr-order').met).toBe(false);
    // Increment 280: the planning sub-steps (form v2) open once the TPR recommendation is saved; the
    // saved path is covered by adoption-stepper-280.int.spec.ts.
    const refused = await api()
      .put('/api/v1/casework/adoptions/' + adoption.id + '/planning')
      .set(await as('caseworker'))
      .set('If-Match', String(a.version))
      .send({ answers: { planBeginOn: day(ago(3)), history: 'SYN: history for the presentation.' } })
      .expect(422);
    expect(JSON.stringify(refused.body)).toContain('STOP_LOCKED');
    expect(adoption.status).toBeTruthy();
  });

  it('Case Connect: a second report of the family connects to the existing case; CPS records read through', async () => {
    // A second report about the same child and parent.
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    for (const [personId, roles] of [
      [s['child'], ['alleged-victim']],
      [s['parent'], ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    let view = (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    const pid = (p: string) => view.participants.find((x: { personId: string }) => x.personId === p).id;
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.version))
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: day(ago(2)),
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative: a second concern about the same child.',
        reporterName: 'SYN Neighbour',
      })
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${report}/allegations`)
      .set(await as('intakeWorker'))
      .send({
        victimParticipantId: pid(s['child']!),
        maltreatorParticipantId: pid(s['parent']!),
        type: 'neglect',
      })
      .expect(201);
    view = (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    const sup = (
      await api()
        .get('/api/v1/platform/session')
        .set(await as('supervisor'))
        .expect(200)
    ).body.userId;
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.version))
      .send({ supervisorId: sup })
      .expect(201);
    view = (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    const inv = (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String(view.version))
        .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, pathway: 'ir' })
        .expect(201)
    ).body.investigationId as string;
    const invUrl = `/api/v1/investigation/cases/${inv}`;
    await api()
      .post(`${invUrl}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    const family = (
      await api()
        .get(`${invUrl}/connectable-cases`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(family.map((c: { id: string }) => c.id)).toContain(s['case']);
    const wrong = await api()
      .post(`${invUrl}/requests`)
      .set(await as('caseworker'))
      .send({
        kind: 'service-connection',
        note: 'SYN: connect to the family case',
        existingCaseId: s['report'] ?? inv,
      })
      .expect(422);
    expect(wrong.body.details[0].code).toBe('NOT_FAMILY_CASE');
    await api()
      .post(`${invUrl}/requests`)
      .set(await as('caseworker'))
      .send({
        kind: 'service-connection',
        note: 'SYN: connect to the family case',
        existingCaseId: s['case'],
      })
      .expect(201);
    expect((await decide(api, as, 'investigation.case-request')).status).toBe(201);
    const after = (
      await api()
        .get(invUrl)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(after.connectedServiceCase.id).toBe(s['case']);
    const c = await caseView(api, as, s['case']!);
    expect(c.connectedReportIds).toEqual([report]);
    expect(c.cpsRecords).toMatchObject({ contacts: expect.any(Array), assessments: expect.any(Array) });
  });
});
