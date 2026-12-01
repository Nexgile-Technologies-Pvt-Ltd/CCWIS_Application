import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 125 (CJAMS): the supervisor reviewing an intake can change it before deciding; the
 * worker who sent it and other supervisors cannot. The intake's submission history lists each
 * request with who it went to and the decision. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Supervisor edits an intake under review', () => {
  let t: T;
  let id = '';
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const view = async (who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const patch = async (who: string, narrative: string, expected: number) => {
    const version = String((await view(who)).version);
    return api()
      .patch(`/api/v1/intake/reports/${id}`)
      .set(await as(who))
      .set('If-Match', version)
      .send({ narrative })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));
  };

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']!, casesup: ROLE_GRANTS['casesup']! },
      { intakeWorker: ['intake'], supervisor: ['casesup'], otherSupervisor: ['casesup'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('only the reviewing supervisor changes a pending intake; the history shows the request', async () => {
    const worker = await as('intakeWorker');
    id = (
      await api()
        .post('/api/v1/intake/reports')
        .set(worker)
        .send({ channel: 'phone', purpose: 'information-referral' })
        .expect(201)
    ).body.id as string;
    const v1 = String((await view()).version);
    await api()
      .patch(`/api/v1/intake/reports/${id}`)
      .set(worker)
      .set('If-Match', v1)
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: '2026-10-01',
        reporterName: 'SYN Reporter',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN caller asked where to find help with rent.',
        // Increment 173 (CJAMS I&R): the requester's zip code and the History Clearance Information.
        reporterDetails: { postalCode: '00000' },
        historyClearanceInfo: 'Not Available',
      })
      .expect(200);
    const vd = String((await view()).version);
    await api()
      .put(`/api/v1/intake/reports/${id}/details`)
      .set(worker)
      .set('If-Match', vd)
      .send({
        answers: { irTypes: ['food'], actionTaken: 'referral-made-to-another-agency' },
      })
      .expect(200);
    const v2 = String((await view()).version);
    // Increment 126: the worker's recommendation (a code from intake-worker-recommendation).
    await api()
      .post(`/api/v1/intake/reports/${id}/transitions/submit`)
      .set(worker)
      .set('If-Match', v2)
      .send({ supervisorId: t.users['supervisor']!.id, recommendation: { code: 'not-a-code' } })
      .expect(422);
    await api()
      .post(`/api/v1/intake/reports/${id}/transitions/submit`)
      .set(worker)
      .set('If-Match', v2)
      .send({
        supervisorId: t.users['supervisor']!.id,
        recommendation: { code: 'approve', note: 'SYN: the referral meets the need.' },
      })
      .expect(201);
    // Increment 126: comments from the worker and the supervisor, newest first.
    await api().post(`/api/v1/intake/reports/${id}/comments`).set(worker).send({ body: 'x' }).expect(422);
    await api()
      .post(`/api/v1/intake/reports/${id}/comments`)
      .set(worker)
      .send({ body: 'SYN: the caller will ring back tomorrow.' })
      .expect(201);
    await api()
      .post(`/api/v1/intake/reports/${id}/comments`)
      .set(await as('supervisor'))
      .send({ body: 'SYN: noted.' })
      .expect(201);

    await patch('intakeWorker', 'SYN: changed by the worker after sending.', 422);
    await patch('otherSupervisor', 'SYN: changed by another supervisor.', 422);
    await patch('supervisor', 'SYN caller asked where to find help with rent and food.', 200);
    const reviewed = String((await view('supervisor')).version);
    await api()
      .put(`/api/v1/intake/reports/${id}/details`)
      .set(await as('supervisor'))
      .set('If-Match', reviewed)
      .send({
        answers: { irTypes: ['food', 'rental-assistance'], actionTaken: 'referral-made-to-another-agency' },
      })
      .expect(200);

    const pending = await view('supervisor');
    expect(pending.narrative).toBe('SYN caller asked where to find help with rent and food.');
    expect(pending).toMatchObject({
      workerRecommendation: 'approve',
      workerRecommendationNote: 'SYN: the referral meets the need.',
    });
    expect(pending.comments.map((c: { body: string }) => c.body)).toEqual([
      'SYN: noted.',
      'SYN: the caller will ring back tomorrow.',
    ]);
    expect(pending.comments[0].authorName).toEqual(expect.any(String));
    expect(pending.decisions).toEqual([
      expect.objectContaining({
        status: 'pending',
        submittedByName: expect.any(String),
        assignedToName: expect.any(String),
        decidedByName: null,
      }),
    ]);
    await api()
      .post(`/api/v1/intake/reports/${id}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending.version))
      .send({ decision: 'screen-in', note: 'SYN referral given' })
      .expect(201);
    expect((await view()).decisions).toEqual([
      expect.objectContaining({ status: 'approved', decidedByName: expect.any(String) }),
    ]);
    // Decided: nobody changes it any more.
    await patch('supervisor', 'SYN: too late.', 422);
  });
});
