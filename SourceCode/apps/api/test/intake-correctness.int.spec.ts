import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 119 (CJAMS parity audit, intake): back-dating the receipt moves the 5-day submit clock,
 * and a CPS intake needs the narrative, the incident details and a known reporter. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Intake correctness', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']! },
      { intakeWorker: ['intake'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('back-dating the receipt moves the submit clock; CPS needs incident and reporter', async () => {
    const auth = await as('intakeWorker');
    const id = (await api().post('/api/v1/intake/reports').set(auth).send({ channel: 'phone' }).expect(201))
      .body.id as string;
    const report = async () => (await api().get(`/api/v1/intake/reports/${id}`).set(auth).expect(200)).body;
    const patch = async (body: object) => {
      const version = String((await report()).version);
      return api()
        .patch(`/api/v1/intake/reports/${id}`)
        .set(auth)
        .set('If-Match', version)
        .send(body)
        .expect(200);
    };

    // Received a week ago: the submit timer is already overdue, and a late reason is now required.
    const weekAgo = new Date(Date.now() - 7 * 24 * 3_600_000).toISOString();
    await patch({ receivedAt: weekAgo });
    const draft = await report();
    const submitTimer = draft.timers.find((x: { key: string }) => x.key === 'intake-submission');
    expect(new Date(submitTimer.dueAt).getTime()).toBeLessThan(Date.now());
    const checks = Object.fromEntries(
      draft.submitChecks.map((c: { key: string; met: boolean }) => [c.key, c.met]),
    );
    expect(checks).toMatchObject({
      'delay-reason-when-late': false,
      'narrative-recorded': false,
      'incident-recorded': false,
      'reporter-recorded': false,
    });

    // An anonymous reporter needs no name; the narrative and the incident are recorded.
    await patch({
      anonymous: true,
      narrative: 'SYN narrative: a neighbour heard shouting.',
      incidentLocation: 'SYN family home',
      incidentDate: '2026-10-01',
    });
    const after = Object.fromEntries(
      (await report()).submitChecks.map((c: { key: string; met: boolean }) => [c.key, c.met]),
    );
    expect(after).toMatchObject({
      'narrative-recorded': true,
      'incident-recorded': true,
      'reporter-recorded': true,
    });

    // CPS-035: the "Anonymous reporter" Role chosen from the list (flag off) needs no name either.
    await patch({ anonymous: false, reporterRole: 'anonymous', reporterName: null, reporterDetails: null });
    const reporter = (await report()).submitChecks.find(
      (c: { key: string }) => c.key === 'reporter-recorded',
    );
    expect(reporter).toMatchObject({ met: true, detail: 'Anonymous' });
  });
});
