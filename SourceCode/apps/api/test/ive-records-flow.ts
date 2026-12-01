import type request from 'supertest';
import { expect } from 'vitest';
import { tenantQuery, type TestTenant } from './support.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;
type Row = Record<string, unknown>;
const BASE = '/api/v1/eligibility';

/**
 * Increment 188 (IVE-FC-1): the first provider places the child; the supervisor approves it. With
 * `first`, checks that the approved removal alone opened no IV-E determination (S3-FC r2).
 */
export async function placeChild(o: {
  api: Api;
  as: As;
  approve: (who: string, kind: string) => Promise<unknown>;
  removal: string;
  startAt: string;
  first?: boolean;
}) {
  if (o.first) {
    const none = await o
      .api()
      .get(`${BASE}/determinations?scope=to-be-assigned`)
      .set(await o.as('ivesup'))
      .expect(200);
    expect(none.body).toHaveLength(0);
  }
  const providers = await o
    .api()
    .get('/api/v1/provider/providers')
    .set(await o.as('caseworker'))
    .expect(200);
  await o
    .api()
    .post(`/api/v1/casework/removals/${o.removal}/placements`)
    .set(await o.as('caseworker'))
    .send({
      providerId: providers.body[0].id,
      setting: 'foster-family-non-relative',
      startAt: o.startAt,
      justification: 'SYN: no relative available on the night of removal.',
    })
    .expect(201);
  await o.approve('supervisor', 'casework.placement');
}

/**
 * Increment 188 (IVE-FC-4, FC-5; FD 11 img14): the Foster Care dashboard rows carry Client ID, Agency,
 * Jurisdiction, Removal Date, Date of Birth, Removal Age, Assignment Status, Eligible Status and
 * Review Period, and the list API searches by those fields.
 */
export async function iveListChecks(o: { api: Api; as: As; removedOn: string }) {
  const list = async (q: string) =>
    (
      await o
        .api()
        .get(`${BASE}/determinations?scope=all${q}`)
        .set(await o.as('ivesup'))
        .expect(200)
    ).body as Row[];
  const [row] = await list('');
  expect(row).toMatchObject({
    removedOn: o.removedOn,
    assignmentStatus: 'Unassigned',
    outcome: null,
    reviewPeriod: { start: o.removedOn, end: null },
    agency: expect.any(String),
    child: { personNumber: expect.any(String), givenName: expect.any(String) },
  });
  const child = row!['child'] as { personNumber: string; familyName: string };
  expect(await list(`&status=pending&removedOn=${o.removedOn}`)).toHaveLength(1);
  expect(await list(`&clientId=${child.personNumber}&last=${child.familyName.slice(0, 3)}`)).toHaveLength(1);
  expect(await list('&status=ineligible')).toHaveLength(0);
  expect(await list('&removedOn=1999-01-01')).toHaveLength(0);
  await o
    .api()
    .get(`${BASE}/determinations?scope=all&removedOn=yesterday`)
    .set(await o.as('ivesup'))
    .expect(422);
}

/**
 * Increment 188 (IVE-FC-33; S3-MX r12–r14 "Period + Final ER"): a court finding made in a month
 * after the removal leaves the child eligible and reimbursable, claimed from the finding's month:
 * the removal month is eligible but not reimbursable. Ends with the order back on the removal day.
 */
export async function iveClaimingChecks(o: {
  api: Api;
  as: As;
  t: Pick<TestTenant, 'pool' | 'agencyId'>;
  id: string;
  hearing: string;
  view: () => Promise<Row>;
}) {
  const [order] = await tenantQuery<{ ordered_on: string }>(
    o.t.pool,
    o.t.agencyId,
    `SELECT to_char(ordered_on, 'YYYY-MM-DD') AS ordered_on FROM court.court_order WHERE hearing_id = $1`,
    [o.hearing],
  );
  const removalMonth = order!.ordered_on.slice(0, 7);
  const [y, m] = removalMonth.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const move = (on: string) =>
    tenantQuery(
      o.t.pool,
      o.t.agencyId,
      'UPDATE court.court_order SET ordered_on = $2 WHERE hearing_id = $1',
      [o.hearing, on],
    );
  const determine = async () =>
    o
      .api()
      .post(`${BASE}/determinations/${o.id}/determine`)
      .set(await o.as('ivespec'))
      .expect(201);

  await move(`${next}-01`);
  await determine();
  const late = await o.view();
  expect(late['outcome']).toBe('eligible-reimbursable');
  const months = late['claimMonths'] as { month: string; claimable: boolean; outcome: string }[];
  expect(months[0]).toMatchObject({
    month: removalMonth,
    claimable: false,
    outcome: 'eligible-non-reimbursable',
  });
  expect(months[1]).toMatchObject({ month: next, claimable: true, outcome: 'eligible-reimbursable' });
  expect(months).toHaveLength(12);
  expect(late['ruleRefs']).toEqual(expect.arrayContaining(['ive.monthly-claiming@v1']));

  await move(order!.ordered_on);
  await determine();
  const back = (await o.view())['claimMonths'] as { claimable: boolean }[];
  expect(back.every((x) => x.claimable)).toBe(true);
}

/** Increment 188 (IVE-FC-62): the three worksheets of the initial determination, audited. */
export async function iveReportChecks(o: { api: Api; as: As; id: string }) {
  const get = async (key: string, who = 'ivespec') =>
    o
      .api()
      .get(`${BASE}/determinations/${o.id}/reports/${key}`)
      .set(await o.as(who));
  const deemed = (await get('deemed-income')).body;
  expect(deemed).toMatchObject({ title: 'Deemed Income Worksheet' });
  expect(deemed.sections.map((s: Row) => s['heading'])).toEqual(
    expect.arrayContaining(['Deemed income', 'Calculation']),
  );
  const assets = (await get('income-asset')).body;
  expect(assets.sections.map((s: Row) => s['heading'])).toEqual(
    expect.arrayContaining(['Income', 'Assets', 'Asset test']),
  );
  const initial = (await get('initial-determination', 'ivesup')).body;
  expect(initial.title).toBe('Initial Eligibility Determination Worksheet');
  expect(initial.sections[0].rows[0]).toEqual({ label: 'Eligible status', value: 'Eligible, reimbursable' });
  expect(initial.header).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Client ID' })]));
  expect((await get('not-a-report')).status).toBe(422);
  expect((await get('deemed-income', 'otherSpec')).status).toBe(403);
}

/**
 * Increment 188: the IV-E Approvals tab (IVE-FC-65), the Disposition (FC-10) and Attachment (FC-10:
 * documents follow the determination's read rule), and the person's Foster Care History (FC-8).
 */
export async function iveRecordsChecks(o: { api: Api; as: As; id: string; child: string }) {
  const { api, as } = o;
  const approvals = async (q: string, who = 'ivesup') =>
    api()
      .get(`${BASE}/approvals${q}`)
      .set(await as(who));
  const approved = (await approvals('?status=approved')).body as Row[];
  expect(approved.find((r) => r['recordId'] === o.id)).toMatchObject({
    program: 'foster-care',
    approvalStatus: 'approved',
    link: 'determinations',
    requestedFrom: expect.any(String),
    child: { personNumber: expect.any(String) },
  });
  expect(((await approvals('?status=review')).body as Row[]).some((r) => r['recordId'] === o.id)).toBe(false);
  expect(((await approvals('?status=approved&program=adoption')).body as Row[]).length).toBe(0);
  expect((await approvals('', 'ivespec')).status).toBe(403);

  const disposition = (
    await api()
      .get(`${BASE}/determinations/${o.id}/disposition`)
      .set(await as('ivespec'))
      .expect(200)
  ).body as Row[];
  expect(disposition[0]).toMatchObject({ status: 'approved', decidedBy: expect.any(String) });
  await api()
    .get(`${BASE}/determinations/${o.id}/disposition`)
    .set(await as('otherSpec'))
    .expect(403);

  const history = (
    await api()
      .get(`${BASE}/persons/${o.child}/foster-care-history`)
      .set(await as('ivesup'))
      .expect(200)
  ).body as Row[];
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({ episodeNo: 1, caseNumber: expect.any(String), exitOn: null });
  expect((history[0]!['determinations'] as Row[]).map((d) => d['periodNo'])).toEqual([0, 1]);
  const others = (
    await api()
      .get(`${BASE}/persons/${o.child}/foster-care-history`)
      .set(await as('otherSpec'))
      .expect(200)
  ).body as Row[];
  expect(others).toEqual([]);

  // The upload itself needs the object store (presigned URL); the read rule is what is new here.
  const docs = async (who: string) =>
    (
      await api()
        .get(`/api/v1/documents?subjectType=eligibility.ive-determination&subjectId=${o.id}`)
        .set(await as(who))
    ).status;
  expect(await docs('ivespec')).toBe(200);
  expect(await docs('ivesup')).toBe(200);
  expect(await docs('otherSpec')).toBe(403);
}
