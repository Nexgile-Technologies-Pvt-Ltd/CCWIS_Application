import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 144 (video fidelity, CJAMS intake screening tab, CPS-IR training video 15m42s–19m58s):
 * the alleged victims and maltreators on the tool, the override choice (screen-in greyed once an
 * item is marked), the response time decision with its immediate criteria, Dangered influence and
 * the derived criteria the server ticks (cps-ir.sdm-derived). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const NO = { providerInvolved: 'no', childFatality: 'no', traffickingConcern: 'no', workerRequest: 'agree' };

describe.skipIf(!url)('screening tool fidelity (increment 144)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']! },
      { intakeWorker: ['intake'] },
      { productDefaults: true, sdmRequired: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  /** A neglect report (its own people) and the calls on its screening tool. */
  const draft = async (family: string) => {
    const { report } = await draftNeglectReport(api, as, family);
    const view = async () =>
      (
        await api()
          .get(`/api/v1/intake/reports/${report}`)
          .set(await as('intakeWorker'))
          .expect(200)
      ).body;
    const sdm = async (answers: object, expected = 200) => {
      const { version } = await view();
      return api()
        .put(`/api/v1/intake/reports/${report}/sdm`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(version))
        .send({ answers })
        .expect((r) => status(r, expected));
    };
    const screening = async () =>
      (
        await api()
          .get(`/api/v1/intake/reports/${report}/screening`)
          .set(await as('intakeWorker'))
          .expect(200)
      ).body;
    return { view, sdm, screening };
  };

  it('lists the people and derives the greyed criteria', async () => {
    const { view, sdm } = await draft('Sdmfidelity');
    const v = await view();
    const victim = v.participants.find((p: { roles: string[] }) => p.roles.includes('alleged-victim')).id;
    const maltreator = v.participants.find((p: { roles: string[] }) =>
      p.roles.includes('alleged-maltreator'),
    ).id;
    // The view says which answers tick which greyed criterion.
    expect(v.sdm.derived['sa-molestation']).toEqual(
      expect.arrayContaining(['md-sexual-abuse', 'rt-sexual-abuse']),
    );
    expect(v.sdm.derived['overrideChoice=screen-in']).toEqual(['rt-screen-in-override']);

    // Section 1: the lists hold people with the role, nobody else.
    await sdm({ ...NO, allegedVictims: [maltreator], 'gn-supervision': true }, 422);
    await sdm({ ...NO, allegedMaltreators: [victim], 'gn-supervision': true }, 422);
    await sdm({ ...NO, allegedVictims: [victim], allegedMaltreators: [maltreator], 'gn-supervision': true });
    expect((await view()).sdm.answers).toMatchObject({ allegedVictims: [victim] });

    // Derived criteria are the server's: a sexual abuse item ticks them; a tick sent without its
    // source is dropped.
    await sdm({
      ...NO,
      'sa-molestation': true,
      responseTimeDecision: 'no-immediate',
      'md-mental-injury': true,
    });
    const derived = (await view()).sdm.answers;
    expect(derived).toMatchObject({ 'md-sexual-abuse': true, 'rt-sexual-abuse': true });
    expect(derived['md-mental-injury']).toBeUndefined();
    // The response-time ticks show only under "No immediate response criteria exist".
    await sdm({ ...NO, 'gn-supervision': true, 'roh-basic-needs': true });
    expect((await view()).sdm.answers['rt-neglect']).toBeUndefined();
    await sdm({
      ...NO,
      'gn-supervision': true,
      'roh-basic-needs': true,
      responseTimeDecision: 'no-immediate',
    });
    expect((await view()).sdm.answers).toMatchObject({ 'rt-neglect': true, 'rt-risk-of-harm': true });
  });

  it('the override choice: screen-in only with nothing marked; reasons only under the choice', async () => {
    const { view, sdm, screening } = await draft('Sdmoverride');
    // Overrides: the screen-in override only when no maltreatment type is marked; the choice itself
    // is the override.
    await sdm({ ...NO, 'gn-supervision': true, overrideChoice: 'screen-in' }, 422);
    await sdm({
      ...NO,
      overrideChoice: 'screen-in',
      'screen-in-override': ['court-order'],
      responseTimeDecision: 'no-immediate',
    });
    expect(await screening()).toMatchObject({
      recommendation: 'screen-in',
      pathway: 'ir',
      responseHours: 24,
    });
    // A list with one value reads back as a list (the store keeps one row per value).
    expect((await view()).sdm.answers).toMatchObject({
      'rt-screen-in-override': true,
      'screen-in-override': ['court-order'],
    });
    await sdm({ ...NO, 'gn-supervision': true, overrideChoice: 'screen-out' });
    expect(await screening()).toMatchObject({ recommendation: 'screen-out' });
    // Reasons of the override not chosen are dropped.
    await sdm({ ...NO, 'gn-supervision': true, overrideChoice: 'none', 'so-duplicate': true });
    expect(await screening()).toMatchObject({ recommendation: 'screen-in', pathway: 'ar' });
  });

  it('the response time decision and Dangered influence', async () => {
    const { view, sdm, screening } = await draft('Sdmresponse');
    // Response time decision: immediate needs a criterion and makes the response immediate; the
    // report's immediate criteria follow the tool.
    await sdm({ ...NO, 'gn-supervision': true, responseTimeDecision: 'immediate' }, 422);
    await sdm({
      ...NO,
      'gn-supervision': true,
      responseTimeDecision: 'immediate',
      immediateCriteria: ['child-alone'],
    });
    expect((await view()).immediateCriteria).toEqual(['child-alone']);
    expect(await screening()).toMatchObject({ responseHours: 0 });
    await sdm({
      ...NO,
      'gn-supervision': true,
      responseTimeDecision: 'no-immediate',
      immediateCriteria: ['child-alone'],
    });
    expect((await view()).immediateCriteria).toEqual([]);
    expect(await screening()).toMatchObject({ responseHours: 120, pathway: 'ar' });

    // Dangered influence: under 1 with corporal punishment is an investigation within 24 hours
    // (product default row of cps-ir.sdm-item); the officer and worker details are kept.
    await sdm({
      ...NO,
      'gn-supervision': true,
      infantCorporalPunishment: 'yes',
      officerFirstName: 'SYN Officer',
      officerLastName: 'SYN Badge',
      officerBadgeNumber: 'SYN-123',
      officerRecordNumber: 'SYN-REC-9',
      dangerWorker: 'SYN Worker',
      dangerSupervisor: 'SYN Supervisor',
    });
    expect(await screening()).toMatchObject({ pathway: 'ir', responseHours: 24 });
    expect((await view()).sdm.answers).toMatchObject({
      officerBadgeNumber: 'SYN-123',
      dangerSupervisor: 'SYN Supervisor',
    });
    await sdm({ ...NO, 'gn-supervision': true, infantCorporalPunishment: 'no' });
    expect(await screening()).toMatchObject({ pathway: 'ar', responseHours: 120 });
  });
});
