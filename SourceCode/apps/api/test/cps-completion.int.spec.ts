import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 90 (CJAMS findings and completion, from the training videos): confirming everyone on the
 * case, a finding's elements form, the explanation narratives, and the completion recommendation and
 * chosen supervisor. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('CPS findings and completion (CJAMS parity)', () => {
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
      { productDefaults: true, personsConfirmedRequired: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('confirms persons, records finding elements and explanations, checks the recommendation and supervisor', async () => {
    const { child, parent, investigationId } = await screenedInNeglectReport(
      api,
      as,
      t.users['caseworker']!.id,
    );
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const post = async (path: string, body: object, expected: number) =>
      api()
        .post(`${base}/${path}`)
        .set(await as('caseworker'))
        .send(body)
        .expect((r) => status(r, expected));
    // Finding elements and explanations name the investigation's version.
    const put = async (path: string, body: object, expected: number) => {
      const { version } = await view();
      return api()
        .put(`${base}/${path}`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    const v0 = await view();
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));

    // Everyone confirmed (agency setting on): the check follows.
    const check = async () =>
      (await view()).prerequisites.find((p: { key: string }) => p.key === 'persons-confirmed');
    expect(await check()).toMatchObject({ met: false, detail: '0 of 2 confirmed' });
    await post(`participants/00000000-0000-7000-8000-000000000000/confirm`, {}, 422);
    await post(`participants/${child}/confirm`, {}, 201);
    await post(`participants/${parent}/confirm`, {}, 201);
    expect(await check()).toMatchObject({ met: true });
    expect((await view()).participants.every((p: { confirmedAt: string | null }) => p.confirmedAt)).toBe(
      true,
    );

    // The finding's elements form (investigation.finding-form; increment 153: neglect + indicated →
    // the CJAMS "NEGLECT INDICATED" elements, none required, element 4 either or both).
    const allegationId = (await view()).allegations[0].id as string;
    await put(`findings/${allegationId}/elements`, { answers: { failure: 'SYN' } }, 422);
    await post(
      'findings',
      { allegationId, finding: 'indicated', rationale: 'SYN: the child was left without food.' },
      201,
    );
    await put(`findings/${allegationId}/elements`, { answers: { circumstances: ['not-a-code'] } }, 422);
    await put(
      `findings/${allegationId}/elements`,
      {
        answers: {
          failure: 'SYN: the child was left alone without food.',
          causedBy: 'SYN parent (parent)',
          circumstances: ['harm', 'substantial-risk'],
          circumstancesNarrative: 'SYN: two collateral contacts confirm the child was alone without food.',
        },
      },
      200,
    );
    await put('explanations', { answers: { victims: 'SYN: the child said no one came home.' } }, 200);
    // Increment 132/142 (F4): If-Match is the case version; a stale one is a 409.
    const read = await view();
    const explain = async (version: number, expected: number) =>
      api()
        .put(`${base}/explanations`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send({ answers: { victims: 'SYN: the child said no one came home.' } })
        .expect((r) => status(r, expected));
    expect((await explain(read.version - 1, 409)).body.code).toBe('VERSION_CONFLICT');
    await explain(read.version, 200);
    await explain(read.version, 409);
    const forms = (await view()).findingForms;
    expect(forms.elements[allegationId]).toMatchObject({
      formKey: 'cps-ir.finding-neglect-indicated',
      answers: { circumstances: ['harm', 'substantial-risk'] },
    });
    expect(forms.explanations.answers).toMatchObject({ victims: 'SYN: the child said no one came home.' });

    // Completion: "Recommend for transfer" needs a connected service case; the supervisor must approve CPS cases.
    await post('transitions/request-completion', { recommendation: 'not-a-code' }, 422);
    await post('transitions/request-completion', { recommendation: 'recommend-for-transfer' }, 422);
    await post('transitions/request-completion', { supervisorId: t.users['caseworker']!.id }, 422);

    // Increment 101: finding notices, once the case is completed (set directly: completion is tested elsewhere).
    await post('notices/prepare', {}, 422);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE investigation.investigation SET status = 'completed', completed_at = now() WHERE id = $1`,
      [investigationId],
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE intake.report SET reporter_mandated = true, reporter_name = 'SYN Teacher' WHERE investigation_id = $1`,
      [investigationId],
    );
    await post('notices/prepare', {}, 201);
    let notices = (await view()).notices as {
      id: string;
      recipientType: string;
      template: string;
      body: string;
      appealBy: string | null;
    }[];
    expect(notices.map((n) => `${n.recipientType}:${n.template}`).sort()).toEqual([
      'maltreator:finding-maltreator',
      'mandated-reporter:reporter-closed',
    ]);
    const letter = notices.find((n) => n.recipientType === 'maltreator')!;
    expect(letter.appealBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(letter.body).toContain('Indicated');
    expect(letter.body).toContain(letter.appealBy!);
    expect(letter.body).not.toContain('{{');
    // Preparing again adds nothing.
    await post('notices/prepare', {}, 201);
    notices = (await view()).notices;
    expect(notices).toHaveLength(2);
    await post(`notices/${letter.id}/sent`, { sentOn: '2999-01-01', method: 'mail' }, 422);
    await post(`notices/${letter.id}/sent`, { sentOn: '2026-10-15', method: 'pigeon' }, 422);
    await post(`notices/${letter.id}/sent`, { sentOn: '2026-10-15', method: 'certified-mail' }, 201);
    expect((await view()).notices.find((n: { id: string }) => n.id === letter.id)).toMatchObject({
      sentOn: '2026-10-15',
      method: 'certified-mail',
    });
  });
});
