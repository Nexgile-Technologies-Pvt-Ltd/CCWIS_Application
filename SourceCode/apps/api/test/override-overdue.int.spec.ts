import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport, screenedInNeglectReport } from './removal-flow.js';
import { ok } from './rfs-cjams-steps.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 100 (CJAMS FD 01 CPS IR): the supervisor's "Navigate to Narrative" override — the
 * narrative corrected and a screened-out report screened in directly — and the overdue reason
 * pop-up, skippable three times. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Intake override to screen in, and the overdue reason pop-up', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());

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

  it('Navigate to Narrative: a screened-out report is corrected and screened in by the supervisor', async () => {
    const { report } = await draftNeglectReport(api, as, 'Overridefield');
    const base = `/api/v1/intake/reports/${report}`;
    const version = async (who = 'supervisor') =>
      (
        await api()
          .get(base)
          .set(await as(who))
          .expect(200)
      ).body.version as number;
    const v1 = await version('intakeWorker');
    await api()
      .post(`${base}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v1))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(ok(201));
    const v2 = await version();
    await api()
      .post(`${base}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(v2))
      .send({ decision: 'screen-out', reason: 'insufficient-information', note: 'SYN: could not locate.' })
      .expect(ok(201));

    // The narrative is corrected first; then the decision.
    const v3 = await version();
    await api()
      .post(`${base}/override/narrative`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v3))
      .send({ narrative: 'SYN narrative: corrected.', reason: 'SYN: new address' })
      .expect(ok(403));
    const v4 = await version();
    await api()
      .post(`${base}/override/narrative`)
      .set(await as('supervisor'))
      .set('If-Match', String(v4))
      .send({
        narrative: 'SYN narrative: the family was found at a new address.',
        reason: 'SYN: address found',
      })
      .expect(ok(201));
    const v5 = await version();
    const overridden = await api()
      .post(`${base}/override/screen-in`)
      .set(await as('supervisor'))
      .set('If-Match', String(v5))
      .send({
        workerId: t.users['caseworker']!.id,
        pathway: 'ir',
        reason: 'SYN: family located; investigate.',
      })
      .expect(ok(201));
    expect(overridden.body).toMatchObject({ status: 'screened-in', decision: 'screen-in' });
    expect(overridden.body.investigationId).toBeTruthy();
    const view = (
      await api()
        .get(base)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(view.narrative).toContain('new address');
    // Once screened in, the screen-in override no longer applies.
    const v6 = await version();
    await api()
      .post(`${base}/override/screen-in`)
      .set(await as('supervisor'))
      .set('If-Match', String(v6))
      .send({ workerId: t.users['caseworker']!.id, reason: 'SYN: again' })
      .expect(ok(422));
  });

  it('the overdue reason pop-up: skipped three times, then answered', async () => {
    const { investigationId } = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async (who = 'caseworker') =>
      (
        await api()
          .get(base)
          .set(await as(who))
          .expect(200)
      ).body;
    const accepted = (await view()).version;
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(accepted))
      .send({})
      .expect(ok(201));
    expect((await view()).overduePrompt).toBeNull();
    // The face-to-face contact is now late.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE workflow.timer SET due_at = now() - interval '2 hours' WHERE record_id = $1 AND key = 'face-to-face'`,
      [investigationId],
    );
    expect((await view()).overduePrompt).toEqual({ due: true, skipsLeft: 3 });
    expect((await view('supervisor')).overduePrompt).toBeNull();
    const skip = async (expected: number) =>
      api()
        .post(`${base}/overdue-prompt/skip`)
        .set(await as('caseworker'))
        .send({})
        .expect(ok(expected));
    await skip(201);
    await skip(201);
    await skip(201);
    expect((await view()).overduePrompt).toEqual({ due: true, skipsLeft: 0 });
    await skip(422);
    await api()
      .post(`${base}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'overdue-reason', note: 'SYN: the family was away; contact attempted twice.' })
      .expect(ok(201));
    expect((await view()).overduePrompt).toBeNull();
  });
});
