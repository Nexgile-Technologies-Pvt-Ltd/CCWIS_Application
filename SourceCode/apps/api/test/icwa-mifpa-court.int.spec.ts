import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 179 (fidelity audit ICWA-16 to ICWA-22; Minn. Stat. 260.758, 260.762, 260.771 subd. 6,
 * 260.773; 25 U.S.C. 1913): active efforts, placement preferences, expert witnesses, emergency
 * proceedings, transfer-pending reviews, voluntary consent and the compliance summary. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const chicago = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
const daysAgo = (n: number) => chicago(new Date(Date.now() - n * DAY));
const plus = (on: string, n: number) =>
  new Date(Date.parse(`${on}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

describe.skipIf(!url)('ICWA: MIFPA court records (increment 179)', () => {
  let t: T;
  const as = async (u = 'caseworker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const post = async (path: string, body: object, expected = 201) =>
    (
      await api()
        .post(`/api/v1/icwa/${path}`)
        .set(await as())
        .send(body)
        .expect(ok(expected))
    ).body;
  const put = async (path: string, version: number, body: object, expected = 200) =>
    (
      await api()
        .put(`/api/v1/icwa/${path}`)
        .set(await as())
        .set('If-Match', String(version))
        .send(body)
        .expect(ok(expected))
    ).body;
  const get = async (path: string) =>
    (
      await api()
        .get(`/api/v1/icwa/${path}`)
        .set(await as())
        .expect(200)
    ).body;
  const child = (path = '') => `children/${s['child']}${path}`;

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
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Mifpacourt');
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as())
      .send({ kind: 'service-connection', note: 'SYN: court involvement expected' })
      .expect(201);
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === 'investigation.case-request');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(201);
    s['case'] = (
      await api()
        .get(inv)
        .set(await as())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    await post(child('/inquiries'), {
      caseId: s['case'],
      askedOn: daysAgo(40),
      respondent: 'parent',
      response: 'reason-to-know',
      tribesNamed: ['syn-tribe-a'],
    });
    await post(child('/affiliations'), {
      tribe: 'syn-tribe-a',
      status: 'claimed',
      source: 'SYN: parent at inquiry',
      effectiveOn: daysAgo(40),
    });
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('active efforts: the ten elements, a period, the determination and completion', async () => {
    const caseId = s['case'];
    await post(
      child('/active-efforts'),
      { caseId, effortOn: daysAgo(5), element: 'bribery', description: 'SYN effort' },
      422,
    );
    const [effort] = await post(child('/active-efforts'), {
      caseId,
      effortOn: daysAgo(10),
      element: 'tribal-guidance',
      description: 'SYN: asked the tribe about family supports',
      partners: 'SYN tribal ICWA designee',
    });
    expect(effort).toMatchObject({ element: 'tribal-guidance', siblingGroupId: null });
    const period = await post(child('/active-effort-periods'), {
      caseId,
      periodFrom: daysAgo(30),
      periodTo: daysAgo(1),
    });
    await post(
      child('/active-effort-periods'),
      { caseId, periodFrom: daysAgo(2), periodTo: daysAgo(0) },
      422,
    );
    let view = (await get(child('/mifpa'))).activeEfforts;
    expect(view.elements).toHaveLength(10);
    const p = view.periods.find((x: { id: string }) => x.id === period.id);
    expect(p.efforts).toEqual([effort.id]);
    expect(p.missingElements).toHaveLength(9);
    expect(p.missingElements).not.toContain('tribal-guidance');
    // ICWA-16: completing without the determination is refused (it could never be recorded after).
    const early = await post(`active-effort-periods/${period.id}/complete`, {}, 422);
    expect(early.message).toMatch(/determination/);
    const determined = { adequacy: 'adequate', determinedBy: 'supervisor', determinedOn: daysAgo(0) };
    await put(
      `active-effort-periods/${period.id}/determination`,
      period.version,
      { ...determined, distinctFromReasonable: false },
      422,
    );
    const d = await put(`active-effort-periods/${period.id}/determination`, period.version, {
      ...determined,
      distinctFromReasonable: true,
    });
    expect(d).toMatchObject({ adequacy: 'adequate', distinctFromReasonable: true });
    await post(`active-effort-periods/${period.id}/complete`, {});
    await post(
      child('/active-efforts'),
      { caseId, effortOn: daysAgo(3), element: 'natural-visits', description: 'SYN visit at home' },
      422,
    );
    view = (await get(child('/mifpa'))).activeEfforts;
    expect(view.periods[0].status).toBe('complete');
  });

  it('placement preferences: rank, diligent search below the first, good cause for a deviation', async () => {
    const base = { caseId: s['case'], placedOn: daysAgo(7), proceeding: 'temporary', orderSource: 'state' };
    const noSearch = await post(
      child('/placement-preferences'),
      { ...base, category: 'indian-foster-home' },
      422,
    );
    expect(noSearch.details[0].field).toBe('searchOn');
    const fourth = await post(child('/placement-preferences'), {
      ...base,
      category: 'indian-foster-home',
      searchOn: daysAgo(8),
    });
    expect(fourth).toMatchObject({ rank: 4, deviation: false, goodCause: null });
    const tribe = await post(child('/placement-preferences'), {
      ...base,
      orderSource: 'tribe',
      tribeOrder: ['extended-family', 'tribal-foster-home', 'noncustodial-parent'],
      category: 'extended-family',
    });
    expect(tribe.rank).toBe(1);
    const outside = { ...base, category: 'none', searchOn: daysAgo(8) };
    expect((await post(child('/placement-preferences'), outside, 422)).details[0].field).toBe('goodCause');
    const dev = await post(child('/placement-preferences'), { ...outside, goodCause: 'no-suitable-family' });
    expect(dev).toMatchObject({ rank: null, deviation: true, courtFindingOn: null });
    let summary = await get(child('/compliance'));
    expect(summary.timeline.map((i: { key: string }) => i.key)).toContain(`preference:${dev.id}`);
    const found = await put(`placement-preferences/${dev.id}/finding`, dev.version, {
      courtFindingOn: daysAgo(1),
    });
    await put(`placement-preferences/${dev.id}/tribal-input`, found.version, {
      tribalInput: 'concur',
      tribalInputOn: daysAgo(1),
    });
    summary = await get(child('/compliance'));
    expect(summary.timeline.map((i: { key: string }) => i.key)).not.toContain(`preference:${dev.id}`);
    expect(summary.placement.deviations).toBe(1);
  });

  it('qualified expert witness: the tribe first, diligent efforts otherwise, then the testimony', async () => {
    const base = {
      caseId: s['case'],
      fullName: 'SYN Expert Witness',
      proceeding: 'placement',
      notAssignedCaseworker: true,
    };
    await post(child('/expert-witnesses'), { ...base, qualification: 'rule-702' }, 422);
    await post(
      child('/expert-witnesses'),
      { ...base, qualification: 'tribe-designated', notAssignedCaseworker: false },
      422,
    );
    const w = await post(child('/expert-witnesses'), {
      ...base,
      qualification: 'rule-702',
      diligentEfforts: 'SYN: asked the tribe twice in writing; no designation',
    });
    expect((await get(child('/compliance'))).timeline.map((i: { key: string }) => i.key)).toContain(
      `witness:${w.id}`,
    );
    const done = await put(`expert-witnesses/${w.id}/testimony`, w.version, {
      testimonyOn: daysAgo(0),
      summary: 'SYN testimony summary',
    });
    expect(done.testimonyOn).toBe(daysAgo(0));
  });

  it('emergency proceedings: 72 hours excluding weekends, 30 days, three findings to extend', async () => {
    const removedAt = new Date(Date.now() - 3_600_000).toISOString();
    const e = await post(child('/emergency'), {
      caseId: s['case'],
      removedAt,
      imminentHarm: 'SYN: imminent physical harm',
    });
    expect(Date.parse(e.hearingDueAt) - Date.parse(removedAt)).toBeGreaterThanOrEqual(3 * DAY);
    expect(e.endsBy).toBe(plus(chicago(new Date(removedAt)), 30));
    await post(child('/emergency'), { caseId: s['case'], removedAt, imminentHarm: 'SYN again' }, 422);
    const held = await put(`emergency/${e.id}/hearing`, e.version, { heldOn: daysAgo(0) });
    const extension = {
      findingsOn: daysAgo(0),
      extendedTo: plus(e.endsBy, 15),
      stillNecessary: true,
      transferNotPossible: true,
    };
    await put(
      `emergency/${e.id}/extension`,
      held.version,
      { ...extension, proceedingNotPossible: false },
      422,
    );
    const ext = await put(`emergency/${e.id}/extension`, held.version, {
      ...extension,
      proceedingNotPossible: true,
    });
    expect(ext.endsBy).toBe(plus(e.endsBy, 15));
    const ended = await put(`emergency/${e.id}/end`, ext.version, {
      endedOn: daysAgo(0),
      endReason: 'returned',
    });
    expect(ended.status).toBe('ended');
  });

  it('transfer pending: ordering opens a 90-day review; the outcome closes the open review', async () => {
    const transfer = await post(child('/transfers'), {
      caseId: s['case'],
      tribe: 'syn-tribe-a',
      requestedBy: 'tribe',
      requestedOn: daysAgo(20),
      requestMethod: 'written-motion',
    });
    await post(`transfers/${transfer.id}/order`, { orderedOn: daysAgo(5) }, 422);
    const found = await put(`transfers/${transfer.id}/findings`, transfer.version, {
      findingsOn: daysAgo(10),
      goodCauseToDeny: false,
    });
    const ordered = await post(`transfers/${transfer.id}/order`, { orderedOn: daysAgo(5) });
    expect(ordered).toMatchObject({ status: 'pending', orderedOn: daysAgo(5) });
    expect(found.version).toBeLessThan(ordered.version);
    let reviews = (await get(child('/emergency'))).transferReviews;
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ status: 'due', dueOn: plus(daysAgo(5), 90) });
    await put(`transfer-reviews/${reviews[0].id}`, reviews[0].version, { heldOn: daysAgo(1) });
    reviews = (await get(child('/emergency'))).transferReviews;
    expect(reviews.map((r: { status: string }) => r.status)).toEqual(['held', 'due']);
    expect(reviews[1].dueOn).toBe(plus(daysAgo(1), 90));
    await post(`transfers/${transfer.id}/outcome`, { outcome: 'transferred', outcomeOn: daysAgo(0) });
    reviews = (await get(child('/emergency'))).transferReviews;
    expect(reviews.map((r: { status: string }) => r.status)).toEqual(['held', 'closed']);
  });

  it('voluntary consent: before a judge, interpreted, withdrawn before the final decree only', async () => {
    const base = {
      caseId: s['case'],
      consentingPersonId: s['parent'],
      consentBy: 'parent',
      consentOn: daysAgo(3),
      judge: 'SYN Judge',
      court: 'SYN District Court',
    };
    await post(child('/consents'), { ...base, consentType: 'tpr', explainedIn: 'interpreted' }, 422);
    await post(
      child('/consents'),
      { ...base, consentingPersonId: s['child'], consentType: 'tpr', explainedIn: 'english' },
      422,
    );
    const tpr = await post(child('/consents'), {
      ...base,
      consentType: 'tpr',
      explainedIn: 'interpreted',
      interpreterLanguage: 'SYN language',
    });
    const decreed = await put(`consents/${tpr.id}/decree`, tpr.version, { finalDecreeOn: daysAgo(2) });
    await put(`consents/${tpr.id}/withdrawal`, decreed.version, { withdrawnOn: daysAgo(1) }, 422);
    const fc = await post(child('/consents'), {
      ...base,
      consentType: 'foster-care',
      explainedIn: 'english',
    });
    await put(`consents/${fc.id}/decree`, fc.version, { finalDecreeOn: daysAgo(1) }, 422);
    const withdrawn = await put(`consents/${fc.id}/withdrawal`, fc.version, {
      withdrawnOn: daysAgo(1),
      childReturnedOn: daysAgo(0),
    });
    expect(withdrawn).toMatchObject({ status: 'withdrawn', childReturnedOn: daysAgo(0) });
    const summary = await get(child('/compliance'));
    expect(summary).toMatchObject({ icwaStatus: 'reason-to-know', consents: { executed: 1, withdrawn: 1 } });
  });
});
