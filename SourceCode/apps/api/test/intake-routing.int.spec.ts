import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 84 (CJAMS intake "submit for approval" and "Screen In"): the intake worker chooses the
 * supervisor the report goes to; it waits in that supervisor's queue. A screen-in without a worker
 * stays with the approving supervisor, who reassigns it; a decision after the screening-approval time
 * (2 hours) needs a delay reason. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Intake routing and case assignment', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const view = async (id: string, who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const queue = async (who: string) =>
    (
      await api()
        .get('/api/v1/work/queue')
        .set(await as(who))
        .expect(200)
    ).body;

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
        otherSupervisor: ['casesup'],
        caseworker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('routes the report to the chosen supervisor; screen-in without a worker stays with them; they reassign', async () => {
    const { report } = await draftNeglectReport(api, as);
    const submit = async (body: object, expected: number) => {
      const v = await view(report);
      return api()
        .post(`/api/v1/intake/reports/${report}/transitions/submit`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(v.version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    await submit({ supervisorId: t.users['caseworker']!.id }, 422);
    await submit({ supervisorId: t.users['otherSupervisor']!.id }, 201);
    // In the chosen supervisor's queue, not the other's.
    expect((await queue('otherSupervisor')).counts.awaitingApproval).toBe(1);
    expect((await queue('supervisor')).counts.awaitingApproval).toBe(0);

    // Two hours later the decision needs a delay reason.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE intake.report SET submitted_at = submitted_at - interval '3 hours' WHERE id = $1`,
      [report],
    );
    const decide = async (body: object, expected: number) => {
      const v = await view(report, 'otherSupervisor');
      return api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('otherSupervisor'))
        .set('If-Match', String(v.version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    // Increment 118: only the chosen supervisor decides; a return needs a note.
    {
      const v = await view(report, 'supervisor');
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String(v.version))
        .send({ decision: 'screen-in', pathway: 'ir', delayReason: 'SYN covering' })
        .expect((res) => status(res, 403));
    }
    await decide({ decision: 'return', delayReason: 'SYN covering' }, 422);
    await decide({ decision: 'screen-in', pathway: 'ir' }, 422);
    const decided = (
      await decide(
        { decision: 'screen-in', pathway: 'ir', delayReason: 'SYN: covering two units today' },
        201,
      )
    ).body;
    expect((await view(report, 'otherSupervisor')).decidedDelayReason).toBe('SYN: covering two units today');

    // No worker chosen: the approving supervisor holds the case.
    const caseId = decided.investigationId as string;
    const cpsCase = async () =>
      (
        await api()
          .get(`/api/v1/investigation/cases/${caseId}`)
          .set(await as('otherSupervisor'))
          .expect(200)
      ).body;
    expect((await cpsCase()).worker.id).toBe(t.users['otherSupervisor']!.id);
    // Increment 118: the supervisor who kept the case can accept and work it.
    await api()
      .post(`/api/v1/investigation/cases/${caseId}/transitions/accept`)
      .set(await as('otherSupervisor'))
      .expect((res) => status(res, 201));

    // Assignees: caseworkers and supervisors; the supervisor reassigns to the caseworker.
    const assignees = (
      await api()
        .get('/api/v1/investigation/cases/assignees')
        .set(await as('otherSupervisor'))
        .expect(200)
    ).body as { id: string; role: string }[];
    expect(assignees.find((a) => a.id === t.users['caseworker']!.id)?.role).toBe('Caseworker');
    expect(assignees.find((a) => a.id === t.users['supervisor']!.id)?.role).toBe('Supervisor');
    const reassign = async (who: string, body: object, expected: number) =>
      api()
        .post(`/api/v1/investigation/cases/${caseId}/reassign`)
        .set(await as(who))
        .send(body)
        .expect((r) => status(r, expected));
    await reassign('caseworker', { workerId: t.users['caseworker']!.id, note: 'SYN: taking it' }, 403);
    await reassign(
      'otherSupervisor',
      { workerId: t.users['intakeWorker']!.id, note: 'SYN: wrong person' },
      422,
    );
    await reassign(
      'otherSupervisor',
      { workerId: t.users['caseworker']!.id, note: 'SYN: family responsibility' },
      201,
    );
    expect((await cpsCase()).worker.id).toBe(t.users['caseworker']!.id);
    // Increment 120 (CJAMS ASSIGNMENTS): the supervisor's primary assignment ended as reassigned.
    const primary = (await cpsCase()).assignments.filter(
      (a: { responsibility: string }) => a.responsibility === 'primary',
    );
    expect(primary).toEqual([
      expect.objectContaining({ userId: t.users['otherSupervisor']!.id, endReason: 'reassigned' }),
      expect.objectContaining({ userId: t.users['caseworker']!.id, endedAt: null }),
    ]);
  });
});
