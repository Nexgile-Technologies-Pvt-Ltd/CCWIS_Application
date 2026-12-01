import type request from 'supertest';
import { expect } from 'vitest';

type Headers = Record<string, string>;

/**
 * Increment 284 (ADP4-35…ADP4-39; GAP2-2, GAP4-23 panels): the adoption case created at break the
 * link shows the video's tabs (Agreement documents and Payments without the old Assistance tab's
 * help), the worker's case list gives the adoption case's child, start and planned end, the new
 * person is "legally adopted" with the prior adoption date, and the Workspace notices come from the
 * records only: a rate period ending within the window, the annual review due (90 days) and a
 * suspension waiting for the supervisor, which is also the adoption case rail's pending approval.
 */
export async function adoptionCasePanels(ctx: {
  readonly api: () => ReturnType<typeof request>;
  readonly cw: () => Promise<Headers>;
  readonly sql: (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;
  readonly dateAgo: (days: number) => string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly agreementId: string;
}): Promise<void> {
  const { api, cw, sql, dateAgo, caseId, childPersonId, agreementId } = ctx;
  const view = (
    await api()
      .get('/api/v1/casework/cases/' + caseId)
      .set(await cw())
      .expect(200)
  ).body;
  expect(view.tabs).toEqual(
    expect.arrayContaining(['agreement-documents', 'payments', 'court', 'assessments', 'services']),
  );
  expect(view.plannedEndOn).toBe('2037-03-03');
  const row = (
    await api()
      .get('/api/v1/casework/cases')
      .set(await cw())
      .expect(200)
  ).body.find((c: { id: string }) => c.id === caseId);
  expect(row).toMatchObject({
    caseType: 'adoption',
    childName: 'Rowan Cedarfield',
    plannedEndOn: '2037-03-03',
    serviceStartOn: view.serviceStartOn,
  });
  const profile = (
    await api()
      .get('/api/v1/persons/' + childPersonId + '/profile')
      .set(await cw())
      .expect(200)
  ).body;
  expect(profile).toMatchObject({ priorAdoption: 'yes', priorAdoptionOn: view.serviceStartOn });

  // Nothing approved yet: no notices, no next review.
  const none = (
    await api()
      .get('/api/v1/finance/subsidy-notices')
      .set(await cw())
      .expect(200)
  ).body;
  expect(none).toMatchObject({ days: 30, defaultDays: 30, notices: [], nextReviews: [] });

  // The moved agreement in force: approved from 300 days ago, a rate period ending in 10 days, and a
  // suspension sent to the supervisor.
  await sql(
    `UPDATE finance.subsidy_agreement SET status = 'approved', start_on = $2, end_on = '2037-03-03' WHERE id = $1`,
    [agreementId, dateAgo(300)],
  );
  await sql(
    `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, begin_on, end_on, approved_end_on, monthly_cents, status, workflow_version, created_by, updated_by)
     SELECT gen_random_uuid(), agency_id, id, $2, $3, $3, 55000, 'approved', 1, created_by, created_by
       FROM finance.subsidy_agreement WHERE id = $1`,
    [agreementId, dateAgo(300), dateAgo(-10)],
  );
  const [suspension] = await sql(
    `INSERT INTO finance.subsidy_suspension (id, agency_id, agreement_id, reason, from_on, source, status, workflow_version, submitted_at, created_by, updated_by)
     SELECT gen_random_uuid(), agency_id, id, 'other', $2, 'worker', 'review', 1, now(), created_by, created_by
       FROM finance.subsidy_agreement WHERE id = $1 RETURNING id`,
    [agreementId, dateAgo(5)],
  );
  const notices = (
    await api()
      .get('/api/v1/finance/subsidy-notices')
      .set(await cw())
      .expect(200)
  ).body;
  expect(notices.notices.map((n: { kind: string; on: string }) => [n.kind, n.on])).toEqual([
    ['suspension-waiting', dateAgo(5)],
    ['rate-ending', dateAgo(-10)],
  ]);
  expect(notices.notices[0]).toMatchObject({
    caseId,
    childPersonId,
    program: 'adoption',
    childName: 'Rowan Cedarfield',
    caseNumber: view.caseNumber,
  });
  expect(notices.nextReviews).toEqual([{ caseId, childPersonId, dueOn: expect.any(String) }]);
  const ninety = (
    await api()
      .get('/api/v1/finance/subsidy-notices?days=90')
      .set(await cw())
      .expect(200)
  ).body;
  expect(ninety.notices.map((n: { kind: string }) => n.kind)).toContain('review-due');
  await api()
    .get('/api/v1/finance/subsidy-notices?days=0')
    .set(await cw())
    .expect(422);

  // The rail's pending approvals.
  const pending = (
    await api()
      .get(`/api/v1/finance/cases/${caseId}/subsidy-pending?childPersonId=${childPersonId}`)
      .set(await cw())
      .expect(200)
  ).body;
  expect(pending.items).toEqual([
    expect.objectContaining({ kind: 'suspension', id: suspension!['id'], sub: 'suspensions' }),
  ]);
}
