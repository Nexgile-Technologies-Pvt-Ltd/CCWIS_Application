import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 4 exit criterion: an information-and-referral intake records the request and what was
 * provided, needs no people or allegations, and is approved by a supervisor without opening a case.
 * The CPS checks do not apply to it, and the CPS purpose is unchanged. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Information and referral end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  const view = async (who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${s['report']}`)
        .set(await as(who))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']!, casesup: ROLE_GRANTS['casesup']! },
      { intakeWorker: ['intake'], supervisor: ['casesup'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('stage 1: an I&R intake shows only its own checks and no screening', async () => {
    await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'phone', purpose: 'not-a-purpose' })
      .expect(422);
    const created = await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'phone', purpose: 'information-referral' })
      .expect(201);
    s['report'] = created.body.id;
    expect(created.body).toMatchObject({
      purpose: 'information-referral',
      workflowKey: 'info-referral.report',
    });
    const draft = await view();
    expect(draft).toMatchObject({
      intake: { purposeLabel: 'Information and referral', opensCase: false },
      details: { formKey: 'info-referral.details', answers: null },
      screening: null,
    });
    // Increment 173 (CJAMS TC_I&R_01 r6): Requester Details (zip code) and History Clearance.
    expect(draft.submitChecks.map((c: { key: string }) => c.key)).toEqual([
      'narrative-recorded',
      'requester-recorded',
      'history-clearance-recorded',
      'delay-reason-when-late',
    ]);
    expect(draft.purposeFields).toMatchObject({
      reporterBlock: 'requester',
      historyClearanceRequired: true,
      workerStatusTable: 'ir-worker-status',
      workerStatusFixed: true,
    });
  });

  it('stage 1: submit needs the narrative, the zip code (or a refusal) and the history clearance', async () => {
    let draft = await view();
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(422);
    await api()
      .patch(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({
        reporterName: 'SYN Requester',
        reporterDetails: { givenName: 'SYN', familyName: 'Requester', phone: '000-000-0000' },
        narrative: 'SYN caller asked where to find help with rent and food.',
        historyClearanceInfo: 'Not Available',
      })
      .expect(200);
    draft = await view();
    const zip = () => draft.submitChecks.find((c: { key: string }) => c.key === 'requester-recorded');
    expect(zip()).toMatchObject({ met: false, detail: 'Zip code missing' });
    await api()
      .patch(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({ reporterDetails: { givenName: 'SYN', familyName: 'Requester', zipRefused: 'yes' } })
      .expect(200);
    draft = await view();
    expect(zip()).toMatchObject({ met: true, detail: 'Refuses to share the zip code' });
    // The I&R checkboxes, Action taken and Agency type are optional; the lists are code tables.
    await api()
      .put(`/api/v1/intake/reports/${s['report']}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({ answers: { irTypes: ['not-a-value'] } })
      .expect(422);
    await api()
      .put(`/api/v1/intake/reports/${s['report']}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({
        answers: {
          irTypes: ['food', 'rental-assistance'],
          actionTaken: 'referral-made-to-another-agency',
          agencyType: 'transportation-assistance',
        },
      })
      .expect(200);
    draft = await view();
    expect(draft.submitChecks.every((c: { met: boolean }) => c.met)).toBe(true);
    expect(draft.details.answers).toMatchObject({ actionTaken: 'referral-made-to-another-agency' });
    // The Status is fixed: whatever is sent, "Recommended to Close I&R" is recorded.
    const submitted = await api()
      .post(`/api/v1/intake/reports/${s['report']}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({ supervisorId: t.users['supervisor']!.id, workerStatus: 'review' })
      .expect(201);
    expect(submitted.body).toMatchObject({
      status: 'pending-approval',
      recommendedPathway: null,
      workerStatus: 'recommended-close-ir',
    });
  });

  it('stage 2: the supervisor approves; no case opens and no override window starts', async () => {
    const approvals = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = approvals.body.find((a: { link: string }) => a.link.endsWith(s['report']!));
    expect(item.summary).toBe('Information and referral: approve or close');
    const pending = await view('supervisor');
    const decided = await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending.version))
      .send({ decision: 'screen-in', note: 'SYN referral given' })
      .expect(201);
    expect(decided.body).toMatchObject({ status: 'screened-in', investigationId: null });
    const closed = await view('supervisor');
    expect(closed).toMatchObject({
      statusLabel: 'Closed at intake',
      timers: [],
      availableActions: [],
    });
  });
});
