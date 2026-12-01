import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MFIRA } from './assessment-answers.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 91 (CJAMS assessments, from the training videos and the screen-to-column mapping):
 * SAFE-C with its derived safety decision and MFIRA with its scored and overridden risk level; once
 * approved they satisfy the completion checks for safety and risk. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const NO_DANGERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));
const SAFE_C = {
  ...NO_DANGERS,
  // Increment 147: date-times (CJAMS "Date Time").
  initiatedOn: '2026-10-16T09:00',
  completedOn: '2026-10-16T10:30',
};
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe.skipIf(!url)('CJAMS assessments: SAFE-C and MFIRA', () => {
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
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('derives the SAFE-C decision and the MFIRA risk level; approved, they meet the completion check', async () => {
    const { child, investigationId } = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const v0 = await view();
    expect(v0.assessmentCatalogue.map((c: { template: string }) => c.template)).toEqual(
      expect.arrayContaining(['safe-c', 'mfira']),
    );
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    const submit = async (body: object, expected: number) =>
      api()
        .post(`${base}/assessments`)
        .set(await as('caseworker'))
        .send(body)
        .expect((r) => status(r, expected));

    // SAFE-C is per child; a danger influence answered Yes needs a comment.
    await submit({ type: 'safe-c', answers: SAFE_C }, 422);
    await submit({ type: 'safe-c', answers: { ...SAFE_C, children: [{ child }], d4: 'yes' } }, 422);
    await submit(
      {
        type: 'safe-c',
        // Increment 147: the child grid names the children the SAFE-C covers.
        // Increment 146: the plan row for danger 4 and a drawn signature make it conditionally safe.
        answers: {
          ...SAFE_C,
          children: [{ child }],
          d4: 'yes',
          d4Comment: 'SYN: disclosure at school',
          plan: [
            {
              source: 'd4',
              specific: 'SYN parent',
              action: 'SYN supervision plan',
              completeBy: '2026-10-31',
              responsible: 'SYN parent',
              reevaluateOn: '2026-10-31',
            },
          ],
          signers: [{ name: 'SYN Parent', signature: SIGNATURE }],
        },
      },
      201,
    );
    // MFIRA: a policy override makes the risk very high whatever the score.
    await submit({ type: 'mfira', answers: { ...MFIRA, po2: 'yes' } }, 201);
    // Increment 127: a second submission while the first waits for the supervisor is refused.
    await submit({ type: 'mfira', answers: { ...MFIRA, po2: 'yes' } }, 422);
    const results = (await view()).assessments.map((a: { type: string; result: string }) => [
      a.type,
      a.result,
    ]);
    expect(results).toEqual(
      expect.arrayContaining([
        ['safe-c', 'conditionally-safe-plan'],
        ['mfira', 'very-high'],
      ]),
    );

    // Approved, SAFE-C counts as safety and MFIRA as risk. Increment 147: the MFIRA needs the
    // supervisor's reviewed date, so it cannot be approved from the queue without it.
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const items = list.body.filter((a: { kind: string }) => a.kind === 'investigation.assessment');
    const ids = Object.fromEntries(
      (await view()).assessments.map((a: { type: string; id: string }) => [a.type, a.id]),
    );
    for (const item of items) {
      const mfira = String(item.title).startsWith('Family Risk Assessment');
      await api()
        .post(`/api/v1/work/approvals/${item.id}/decide`)
        .set(await as('supervisor'))
        .set('If-Match', String(item.version))
        .send({ decision: 'approve', note: 'SYN review' })
        .expect((r) => status(r, mfira ? 422 : 201));
    }
    await api()
      .post(`${base}/assessments/${ids['mfira']}/review`)
      .set(await as('supervisor'))
      .send({ status: 'accepted', reviewedOn: '2026-10-17', comments: 'SYN review' })
      .expect((r) => status(r, 201));
    // Increment 117: IR completion covers every child in the household (here, the victim only).
    expect(
      (await view()).prerequisites.find((p: { key: string }) => p.key === 'household-assessments-approved'),
    ).toMatchObject({
      met: true,
    });
  });
});
