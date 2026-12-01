import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 177 (CJAMS Court; MAP r304-319, r651-722; S-ADP r52-67, S-GAP r64-73): hearing details,
 * Concluded with the next hearing scheduled; the court ordered language giving the IV-E findings,
 * the multi-select outcome giving the order type, the removal episode, checklist and health care
 * decision maker; CJAMS legal custody; TPR granted and denied with the appeal block. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)('Increment 177: CJAMS court', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const court = async () =>
    (
      await api()
        .get(`/api/v1/court/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const post = async (path: string, body: object, status = 201) =>
    api()
      .post(`/api/v1/court/${path}`)
      .set(await as('caseworker'))
      .send(body)
      .expect(status);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Courtfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    s['petition'] = (
      await post(`cases/${s['case']}/petitions`, {
        childPersonId: s['child'],
        type: 'tpr',
        filedOn: day(ago(9)),
        court: 'SYN Juvenile Court',
      })
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a concluded hearing keeps its CJAMS details and schedules the next hearing', async () => {
    s['hearing'] = (
      await post(`petitions/${s['petition']}/hearings`, {
        type: 'tpr',
        scheduledAt: ago(2),
        details: { hearingTypes: ['permanency'], noticeSentOn: day(ago(20)) },
      })
    ).body.id;
    const bad = await post(
      `hearings/${s['hearing']}/outcome`,
      { status: 'held', heldAt: ago(2), nextHearing: { scheduledAt: ago(3), type: 'review' } },
      422,
    );
    expect(bad.body.details[0].code).toBe('NOT_AFTER');
    const next = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await post(`hearings/${s['hearing']}/outcome`, {
      status: 'held',
      heldAt: ago(2),
      judge: 'SYN Judge',
      details: {
        magistrate: 'SYN Magistrate',
        state: 'MN',
        county: 'Demo County',
        exceptionAppealFiled: false,
      },
      nextHearing: { scheduledAt: next, type: 'review' },
    });
    const hearings = (await court()).petitions[0].hearings;
    expect(hearings).toHaveLength(2);
    expect(hearings.find((h: { id: string }) => h.id === s['hearing'])).toMatchObject({
      status: 'held',
      details: { magistrate: 'SYN Magistrate', county: 'Demo County', hearingTypes: ['permanency'] },
    });
    expect(hearings.find((h: { id: string }) => h.id !== s['hearing'])).toMatchObject({
      status: 'scheduled',
      type: 'review',
    });
  });

  it('a concluded hearing stores the date it was held, not the day it was recorded (increment 185)', async () => {
    const hearing = async (scheduledAt: string) =>
      (await post(`petitions/${s['petition']}/hearings`, { type: 'review', scheduledAt })).body.id as string;
    const heldOn = async (id: string) =>
      (await court()).petitions[0].hearings.find((h: { id: string }) => h.id === id).heldAt as string;
    const given = await hearing(ago(6));
    const heldAt = ago(4);
    await post(`hearings/${given}/outcome`, { status: 'held', heldAt });
    expect(await heldOn(given)).toBe(heldAt);
    // No held date given: the scheduled time stands, not the save time.
    const scheduledAt = ago(5);
    const unstated = await hearing(scheduledAt);
    await post(`hearings/${unstated}/outcome`, { status: 'held' });
    expect(await heldOn(unstated)).toBe(scheduledAt);
  });

  it('the order: outcomes give the type, language gives the findings, removal episode and HCDM', async () => {
    const order = (body: object, status = 201) => post(`hearings/${s['hearing']}/order`, body, status);
    const base = { orderedOn: day(ago(2)), note: 'SYN: order details.' };
    expect((await order(base, 422)).body.details[0].code).toBe('REQUIRED');
    const contradictory = await order(
      {
        ...base,
        outcomes: ['tpr-granted'],
        details: { language: { 'contrary-to-welfare': {}, 'not-contrary-to-welfare': {} } },
      },
      422,
    );
    expect(contradictory.body.details[0].code).toBe('CONTRADICTORY');
    const noEfforts = await order(
      { ...base, outcomes: ['tpr-granted'], details: { language: { 'no-efforts-prevent': {} } } },
      422,
    );
    expect(noEfforts.body.details[0].code).toBe('ACKNOWLEDGE_NO_EFFORTS');
    await order({
      ...base,
      outcomes: ['review-held', 'tpr-granted'],
      removalId: s['removal'],
      details: {
        language: { 'contrary-to-welfare': { details: 'SYN detail' }, 'efforts-finalize': {} },
        checklist: { received: {}, visitation: { details: 'SYN: weekly' } },
        hcdm: { role: 'agency', authorized: true, name: 'SYN Decision Maker' },
      },
    });
    const h = (await court()).petitions[0].hearings.find((x: { id: string }) => x.id === s['hearing']);
    expect(h.order).toMatchObject({
      type: 'tpr-granted',
      outcomes: ['review-held', 'tpr-granted'],
      contraryToWelfare: true,
      reasonableEffortsPermanency: true,
      reasonableEffortsPrevent: null,
      removalId: s['removal'],
      details: { hcdm: { role: 'agency', authorized: true } },
    });
  });

  it('legal custody takes the CJAMS custodian, person and details (a person custody, increment 267)', async () => {
    await post(`cases/${s['case']}/custody`, {
      childPersonId: s['child'],
      custodian: 'caretaker-guardianship',
      fromOn: day(ago(10)),
      custodianPersonId: s['parent'],
      details: { relationship: 'Mother', homePhone: '555-0101', reason: 'SYN: shelter order' },
    });
    const c = await court();
    expect(c.custody[0]).toMatchObject({
      custodian: 'caretaker-guardianship',
      custodianPersonId: s['parent'],
      details: { relationship: 'Mother', reason: 'SYN: shelter order' },
    });
    expect(c.removals).toEqual([expect.objectContaining({ id: s['removal'], childPersonId: s['child'] })]);
  });

  it('TPR: the CJAMS details; the appeal is recorded later and holds the termination until decided', async () => {
    const rights = `cases/${s['case']}/parental-rights`;
    const noStatus = await post(
      rights,
      { childPersonId: s['child'], parentPersonId: s['parent'], effectiveOn: day(ago(2)) },
      422,
    );
    expect(noStatus.body.details[0].code).toBe('REQUIRED');
    const granted = (
      await post(rights, {
        childPersonId: s['child'],
        parentPersonId: s['parent'],
        decision: 'granted',
        status: 'terminated',
        effectiveOn: day(ago(2)),
        details: {
          servedOn: day(ago(30)),
          methodOfService: 'personal',
          contested: 'no',
          petitionOn: day(ago(9)),
          decisionOn: day(ago(2)),
          relationship: 'biological-mother',
          termination: 'without-contact',
        },
      })
    ).body;
    expect(granted).toMatchObject({ status: 'terminated', decision: 'granted', appealed: false });
    const update = async (details: object, version: number, status = 200) =>
      api()
        .put(`/api/v1/court/parental-rights/${granted.id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send({ details })
        .expect(status);
    expect((await update({ appealed: true }, granted.version, 422)).body.details[0].code).toBe('REQUIRED');
    const appealed = (
      await update({ appealed: true, appealedBy: 'client', appealOn: day(ago(1)) }, granted.version)
    ).body;
    expect(appealed.appealed).toBe(true);
    await update({ appealDecision: 'affirmed', appealDecisionOn: day(ago(0)) }, granted.version, 409);
    const decided = (
      await update({ appealDecision: 'affirmed', appealDecisionOn: day(ago(0)) }, appealed.version)
    ).body;
    expect(decided).toMatchObject({
      appealed: false,
      details: { appealedBy: 'client', appealDecision: 'affirmed' },
    });
  });
});
