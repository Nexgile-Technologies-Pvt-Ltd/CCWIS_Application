import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MFIRA } from './assessment-answers.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 147 (CPS-IR video v1 @43m38s–58m30s, matrix G2 and G3): on the CPS case an assessment is
 * saved as a draft, changed, deleted, sent to a chosen supervisor, returned, changed and sent again;
 * one SAFE-C covers several children; the supervisor's review needs an Assessment Status and, for
 * MFIRA, the reviewed date; the times, names and history are on the record. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const NO_DANGERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));

describe.skipIf(!url)('CPS assessment lifecycle (increment 147)', { timeout: 120_000 }, () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        supervisor2: ['casesup'],
        caseworker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('drafts, changes, deletes, routes, returns and resends; one SAFE-C covers two children', async () => {
    const { child, investigationId } = await screenedInNeglectReport(
      api,
      as,
      t.users['caseworker']!.id,
      'Lifecyclefam',
    );
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async (who = 'caseworker') =>
      (
        await api()
          .get(base)
          .set(await as(who))
          .expect(200)
      ).body;
    const v0 = await view();
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    // A sibling under 18 in the household: a second child the SAFE-C can cover.
    const sibling = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName: 'Sibling', familyName: 'Lifecyclefam', birthDate: '2012-05-05' })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`${base}/participants`)
      .set(await as('caseworker'))
      .send({ personId: sibling, roles: ['household-member'] })
      .expect((r) => status(r, 201));
    const latest = async (type: string, who = 'caseworker') =>
      (await view(who)).assessments.find((a: { type: string }) => a.type === type);

    // Save as draft: required answers may be missing; nothing goes to the supervisor.
    const draft = await api()
      .post(`${base}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'safe-c', draft: true, answers: { children: [{ child }], d1: 'no' } })
      .expect((r) => status(r, 201));
    expect(draft.body.result).toBeNull();
    let a = await latest('safe-c');
    expect(a).toMatchObject({ status: 'draft', submittedAt: null, childPersonIds: [child] });
    expect(a.history.map((h: { status: string }) => h.status)).toEqual(['drafted']);
    // A wrong answer is still refused in a draft; a child not on the case too.
    await api()
      .post(`${base}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'safe-c', draft: true, answers: { initiatedOn: '2026-10-16' } })
      .expect((r) => status(r, 422));

    // Change it: If-Match is required and must be current.
    const full = {
      ...NO_DANGERS,
      children: [{ child }, { child: sibling }],
      initiatedOn: '2026-10-16T09:00',
      completedOn: '2026-10-16T11:15',
      caseworkerSignature: SIGNATURE,
    };
    const revise = async (version: number | null, answers: object, expected: number) => {
      const req = api()
        .put(`${base}/assessments/${a.id}`)
        .set(await as('caseworker'));
      if (version !== null) req.set('If-Match', String(version));
      return req.send({ answers }).expect((r) => status(r, expected));
    };
    await revise(null, full, 422);
    await revise(a.version + 5, full, 409);
    await revise(a.version, full, 200);
    a = await latest('safe-c');
    expect(a.childPersonIds).toEqual([child, sibling]);

    // A second draft is deleted (If-Match); it leaves the case.
    const other = await api()
      .post(`${base}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'mfira', draft: true, answers: {} })
      .expect((r) => status(r, 201));
    const mfiraDraft = (await view()).assessments.find((x: { id: string }) => x.id === other.body.id);
    await api()
      .delete(`${base}/assessments/${mfiraDraft.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(mfiraDraft.version))
      .expect((r) => status(r, 200));
    expect((await view()).assessments.some((x: { id: string }) => x.id === mfiraDraft.id)).toBe(false);

    // Send to a chosen supervisor; the submission time is stamped and the supervisor is named.
    await api()
      .post(`${base}/assessments/${a.id}/submit`)
      .set(await as('caseworker'))
      .send({ supervisorId: t.users['supervisor2']!.id })
      .expect((r) => status(r, 201));
    a = await latest('safe-c');
    expect(a).toMatchObject({ status: 'submitted', result: 'safe', routedTo: t.users['supervisor2']!.id });
    expect(a.submittedAt).toBeTruthy();
    expect(a.routedToName).toBeTruthy();
    // A draft cannot be deleted once sent.
    await api()
      .delete(`${base}/assessments/${a.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(a.version))
      .expect((r) => status(r, 422));

    // The supervisor must choose an Assessment Status (CJAMS @57m00s).
    const reviewAs = async (who: string, id: string, body: object, expected: number) =>
      api()
        .post(`${base}/assessments/${id}/review`)
        .set(await as(who))
        .send(body)
        .expect((r) => status(r, expected));
    const none = await reviewAs('supervisor2', a.id, { comments: 'SYN' }, 422);
    expect(none.body.details[0].message).toBe('Please select Assessment Status');
    await reviewAs('supervisor2', a.id, { status: 'rejected', comments: 'SYN add the caregivers' }, 201);
    a = await latest('safe-c');
    expect(a).toMatchObject({ status: 'returned', decisionNote: 'SYN add the caregivers' });

    // Changed and sent again after the return; accepted with a signature.
    await revise(a.version, { ...full, caseworkerComments: 'SYN caregivers added' }, 200);
    await api()
      .post(`${base}/assessments/${a.id}/submit`)
      .set(await as('caseworker'))
      .send({})
      .expect((r) => status(r, 201));
    await reviewAs('supervisor', a.id, { status: 'accepted', signature: SIGNATURE }, 201);
    a = await latest('safe-c', 'supervisor');
    expect(a).toMatchObject({ status: 'approved', supervisorSignature: SIGNATURE });
    expect(a.decidedAt).toBeTruthy();
    expect(a.history.map((h: { status: string }) => h.status)).toEqual([
      'drafted',
      'revised',
      'submitted',
      'returned',
      'revised',
      'resubmitted',
      'approved',
    ]);

    // MFIRA: the supervisor's reviewed date is required to accept it.
    const mfira = await api()
      .post(`${base}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'mfira', answers: MFIRA })
      .expect((r) => status(r, 201));
    expect(mfira.body.result).toBe('moderate');
    const noDate = await reviewAs('supervisor', mfira.body.id, { status: 'accepted' }, 422);
    expect(noDate.body.details[0].message).toBe('Please select Supervisor Reviewed Date');
    await reviewAs('supervisor', mfira.body.id, { status: 'accepted', reviewedOn: '2026-10-17' }, 201);
    expect(await latest('mfira')).toMatchObject({ status: 'approved', reviewedOn: '2026-10-17' });
    // Both children are covered by the one SAFE-C for the completion check.
    expect(
      (await view()).prerequisites.find((p: { key: string }) => p.key === 'household-assessments-approved'),
    ).toMatchObject({ met: true });
  });
});
