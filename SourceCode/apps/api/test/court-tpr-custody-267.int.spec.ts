import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 267 (ADP1-24, ADP1-27, ADP4-7, ADP4-8, GAP2-32, GAP2-33; defect D12): the TPR detail
 * pre-fill after a TPR order (parents on the petition, petition and order dates, contested from the
 * hearing type, the decision from the outcome); the custody values of the guardianship and adoption
 * walks with the custodian named where a person holds the custody; overlap warnings. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)('Increment 267: court fidelity for TPR and custody', () => {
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
  const prefill = async (orderId: string, who = 'caseworker', status = 200) =>
    (
      await api()
        .get(`/api/v1/court/orders/${orderId}/tpr-prefill`)
        .set(await as(who))
        .expect(status)
    ).body;

  /** A petition, a held hearing of the given type and its order with the outcomes. */
  const ordered = async (petition: object, hearingType: string, outcomes: string[], orderedOn: string) => {
    const petitionId = (
      await post(`cases/${s['case']}/petitions`, {
        childPersonId: s['child'],
        court: 'SYN Juvenile Court',
        ...petition,
      })
    ).body.id;
    const hearingId = (
      await post(`petitions/${petitionId}/hearings`, { type: hearingType, scheduledAt: ago(3) })
    ).body.id;
    await post(`hearings/${hearingId}/outcome`, { status: 'held', heldAt: ago(3) });
    return (await post(`hearings/${hearingId}/order`, { orderedOn, outcomes, note: 'SYN: order details.' }))
      .body.id as string;
  };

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
    const opened = await openCase(api, as, t.users, 'Tprfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('pre-fills the TPR detail from the petition, the hearing type and the order (ADP1-24)', async () => {
    s['tprOrder'] = await ordered(
      { type: 'guardianship-tpr', filedOn: day(ago(13)), otherClientPersonIds: [s['parent']] },
      'tpr-guardianship-uncontested',
      ['tpr-granted'],
      day(ago(3)),
    );
    expect(await prefill(s['tprOrder']!)).toEqual({
      orderId: s['tprOrder'],
      childPersonId: s['child'],
      decision: 'granted',
      contested: 'no',
      petitionOn: day(ago(13)),
      decisionOn: day(ago(3)),
      parents: [{ parentPersonId: s['parent'], recorded: false }],
    });
  });

  it('marks a parent whose TPR is recorded, so the detail does not open for them again', async () => {
    const p = await prefill(s['tprOrder']!);
    await post(`cases/${s['case']}/parental-rights`, {
      childPersonId: s['child'],
      parentPersonId: s['parent'],
      decision: p.decision,
      status: 'terminated',
      effectiveOn: p.decisionOn,
      details: {
        contested: p.contested,
        petitionOn: p.petitionOn,
        decisionOn: p.decisionOn,
        relationship: 'biological-mother',
      },
    });
    expect((await prefill(s['tprOrder']!)).parents).toEqual([
      { parentPersonId: s['parent'], recorded: true },
    ]);
  });

  it('a petition naming no parent takes the parents of the case; no TPR outcome gives no detail', async () => {
    const order = await ordered(
      { type: 'cina', filedOn: day(ago(20)) },
      'review',
      ['review-held'],
      day(ago(3)),
    );
    const p = await prefill(order);
    expect(p).toMatchObject({ decision: null, contested: null });
    expect(p.parents.map((x: { parentPersonId: string }) => x.parentPersonId)).toEqual([s['parent']]);
  });

  it('a contested TPR hearing pre-sets contested; TPR Denied pre-sets denied', async () => {
    const order = await ordered(
      { type: 'tpr', filedOn: day(ago(15)) },
      'tpr-guardianship-contested',
      ['tpr-denied'],
      day(ago(3)),
    );
    expect(await prefill(order)).toMatchObject({ decision: 'denied', contested: 'yes' });
  });

  it('only who records the court information reads the pre-fill', async () => {
    await prefill(s['tprOrder']!, 'intakeWorker', 403);
  });

  it('has the custody values of the walks; a custody a person holds needs the custodian (D12)', async () => {
    const custodyUrl = `cases/${s['case']}/custody`;
    const c0 = await court();
    expect(c0.custodyHolders).toMatchObject({
      'committed-agency': { holder: 'agency', nameRequired: false },
      'guardianship-to-agency': { holder: 'agency', nameRequired: false },
      'custody-guardianship-relative': { holder: 'person', nameRequired: true },
      'final-decree-adoption': { holder: 'person', nameRequired: true },
      'co-committed-juvenile': { holder: 'agency', nameRequired: false },
    });
    await post(custodyUrl, {
      childPersonId: s['child'],
      custodian: 'committed-agency',
      fromOn: day(ago(60)),
    });
    const agencyWithPerson = await post(
      custodyUrl,
      {
        childPersonId: s['child'],
        custodian: 'guardianship-to-agency',
        fromOn: day(ago(30)),
        custodianPersonId: s['parent'],
      },
      422,
    );
    expect(agencyWithPerson.body.details[0].code).toBe('AGENCY_CUSTODY');
    const unnamed = await post(
      custodyUrl,
      { childPersonId: s['child'], custodian: 'custody-guardianship-relative', fromOn: day(ago(10)) },
      422,
    );
    expect(unnamed.body.details[0]).toMatchObject({ field: 'custodianPersonId', code: 'CUSTODIAN_REQUIRED' });
    await post(custodyUrl, {
      childPersonId: s['child'],
      custodian: 'custody-guardianship-relative',
      custodianName: 'SYN Relative Guardian',
      fromOn: day(ago(10)),
    });
    const rows = (await court()).custody as {
      custodian: string;
      custodianName: string | null;
      toOn: string | null;
      overlaps: string[];
    }[];
    expect(rows.find((r) => r.custodian === 'committed-agency')).toMatchObject({ toOn: day(ago(10)) });
    expect(rows.find((r) => r.custodian === 'custody-guardianship-relative')).toMatchObject({
      custodianName: 'SYN Relative Guardian',
      toOn: null,
      overlaps: [],
    });
  });

  it('records the Final Decree of Adoption with the adoptive parent named (ADP4-7, ADP4-8)', async () => {
    await post(`cases/${s['case']}/custody`, {
      childPersonId: s['child'],
      custodian: 'final-decree-adoption',
      custodianName: 'SYN Adoptive Parent',
      fromOn: day(ago(1)),
    });
    const c = await court();
    const open = c.custody.filter((r: { toOn: string | null }) => !r.toOn);
    expect(open).toEqual([
      expect.objectContaining({ custodian: 'final-decree-adoption', custodianName: 'SYN Adoptive Parent' }),
    ]);
    expect(c.custodyElsewhere).toEqual([]);
  });
});
