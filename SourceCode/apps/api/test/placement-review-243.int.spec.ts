import { PROVIDER_INTERFACE_GRANTS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 243 (spec part A OOH-26, 29, 31; spec part B, B6): the Add Provider rules the API keeps
 * (Comments on a decline, the automatic referral sent date, the outside-jurisdiction check box),
 * the supervisor's placement review read, the subject of an approval item, and the Person tab guard
 * for a child with an Out of Home program. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

const today = () =>
  new Set(
    ['UTC', 'America/Chicago', 'America/New_York'].map((timeZone) =>
      new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()),
    ),
  );

describe.skipIf(!url)('Increment 243: Add Provider, placement review and the Person tab guard', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const place = async (body: Record<string, unknown>, expected: number) =>
    api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({ providerId: s['provider'], startAt: ago(2), ...body })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        'provider-interface': PROVIDER_INTERFACE_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        interface: ['provider-interface'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Larchmont');
    Object.assign(s, { case: opened.caseId, child: opened.child });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    s['provider'] = (
      await api()
        .put('/api/v1/provider/providers/by-external-id/SYN-PRV-243')
        .set({ ...(await as('interface')), 'If-Match': '0' })
        .send({
          name: 'SYN Foster Home Linden',
          county: 'Demo County',
          capacity: 2,
          licenceStatus: 'licensed',
          type: 'foster-home',
          phone: '555-0143',
          organizationName: 'SYN Family Services',
          primaryWorker: 'SYN Coordinator Ray',
          programName: 'SYN Resource Program',
          searchAttributes: { placementStructures: ['regular-foster-care'] },
        })
        .expect(200)
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a decline needs Comments, and the referral sent date is set by the server', async () => {
    const decline = {
      referralSentOn: '2026-01-01',
      responseAccepted: 'no',
      declineReason: 'no-capacity',
      structure: 'regular-foster-care',
    };
    const refused = await place({ details: decline }, 422);
    expect(refused.body.details[0]).toMatchObject({ field: 'responseComments', code: 'REQUIRED' });
    const declined = await place(
      { details: { ...decline, responseComments: 'SYN: the home is full this month.' } },
      201,
    );
    expect(declined.body.status).toBe('declined');
    expect(today()).toContain(declined.body.details.referralSentOn);
  });

  it('the outside-jurisdiction check box needs where the placement is', async () => {
    const details = {
      responseAccepted: 'yes',
      structure: 'regular-foster-care',
      relationshipToChild: 'non-relative',
      outsideJurisdiction: true,
      luggage: { had: 'no', newPurchased: 'yes' },
    };
    const justification = 'SYN: the closest licensed home to the child’s school.';
    const refused = await place({ details, justification }, 422);
    expect(refused.body.details[0]).toMatchObject({ field: 'location', code: 'REQUIRED' });
    const sent = await place(
      { details, justification, location: 'out-of-state', jurisdiction: 'SYN Neighbouring State' },
      201,
    );
    expect(sent.body).toMatchObject({ status: 'submitted', location: 'out-of-state' });
    s['placement'] = sent.body.id;
  });

  it('the supervisor reads the B6 review fields from the approval item’s subject', async () => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === 'casework.placement');
    expect(item).toMatchObject({ subjectType: 'casework.placement', subjectId: s['placement'] });
    const review = (
      await api()
        .get(`/api/v1/casework/placements/${item.subjectId}/review`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(review).toMatchObject({
      id: s['placement'],
      type: 'placement',
      status: 'submitted',
      provider: {
        externalId: 'SYN-PRV-243',
        name: 'SYN Foster Home Linden',
        organizationName: 'SYN Family Services',
        phone: '555-0143',
        primaryWorker: 'SYN Coordinator Ray',
        programName: 'SYN Resource Program',
      },
      outsideJurisdiction: true,
      jurisdiction: 'SYN Neighbouring State',
      relationshipToChild: 'non-relative',
      structure: 'regular-foster-care',
      responseAccepted: 'yes',
      declineReason: null,
    });
    expect(today()).toContain(review.referralSentOn);
    expect(review.rateCategory).toMatchObject({ category: expect.any(String) });
    // The intake worker cannot read service cases.
    await api()
      .get(`/api/v1/casework/placements/${s['placement']}/review`)
      .set(await as('intakeWorker'))
      .expect(403);
    await api()
      .get('/api/v1/casework/placements/00000000-0000-4000-8000-000000000000/review')
      .set(await as('supervisor'))
      .expect(404);
  });

  it('a child with an Out of Home program gets living arrangements on the Placement tab only', async () => {
    const records = (
      await api()
        .get(`/api/v1/persons/${s['child']}/records`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    // Increment 229 owns the rule (casework.living-arrangement-entry): the case that holds them.
    expect(records.livingArrangementCase).toBeTruthy();
    const refused = await api()
      .post(`/api/v1/persons/${s['child']}/records/living-arrangement`)
      .set(await as('caseworker'))
      .send({ answers: { type: 'mothers-home', startOn: '2026-01-01' } })
      .expect(422);
    expect(refused.body.details[0]).toMatchObject({ field: 'kind', code: 'USE_PLACEMENT_TAB' });
    expect(refused.body.message).toMatch(/Placement tab/);
  });
});
