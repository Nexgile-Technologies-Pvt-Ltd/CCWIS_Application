import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 227 (OOH-D-12): legal custody is corrected (the end date included) and a mistaken
 * record is deleted with a reason (soft delete, audited); the overlap rule holds on an edit; the
 * form pre-fills the chosen person's address, phone and relationship to the child. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

interface CustodyRow {
  id: string;
  caseNumber: string;
  custodian: string;
  custodianPersonName: string | null;
  fromOn: string;
  toOn: string | null;
  version: number;
}

describe.skipIf(!url)('Increment 227: legal custody maintenance', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const custodyUrl = (id?: string) => `/api/v1/court/cases/${s['case']}/custody${id ? '/' + id : ''}`;
  const court = async () =>
    (
      await api()
        .get(`/api/v1/court/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const row = async (id: string) =>
    (await court()).custody.find((c: CustodyRow) => c.id === id) as CustodyRow;
  /** If-Match for the first period, read before each test that changes it (it does not change on a refusal). */
  let agencyVersion = '0';
  const readAgencyVersion = async () => {
    agencyVersion = String((await row(s['agency']!)).version);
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
    const opened = await openCase(api, as, t.users, 'Custodyfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    for (const [fromOn, custodian] of [
      [day(ago(30)), 'agency'],
      [day(ago(10)), 'relative'],
    ] as const) {
      const r = await api()
        .post(custodyUrl())
        .set(await as('caseworker'))
        .send({ childPersonId: s['child'], custodian, fromOn })
        .expect(201);
      s[custodian] = r.body.id;
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  it('shows the grid columns: case ID, custody, custodian, child, begin and end, version', async () => {
    const c = await court();
    expect(c.custody).toHaveLength(2);
    const first = await row(s['agency']!);
    expect(first).toMatchObject({ custodian: 'agency', fromOn: day(ago(30)), toOn: day(ago(10)) });
    expect(first.caseNumber).toMatch(/\S/);
    expect(typeof first.version).toBe('number');
  });

  it('edits a record, the end date and the custodian on the case included (If-Match)', async () => {
    const before = await row(s['relative']!);
    const r = await api()
      .put(custodyUrl(s['relative']))
      .set(await as('caseworker'))
      .set('If-Match', String(before.version))
      .send({
        childPersonId: s['child'],
        custodian: 'parent',
        custodianPersonId: s['parent'],
        fromOn: day(ago(10)),
        toOn: day(ago(1)),
        details: { relationship: 'SYN Mother', reason: 'SYN: corrected after the hearing' },
      })
      .expect(200);
    expect(r.body.version).toBe(before.version + 1);
    const after = await row(s['relative']!);
    expect(after).toMatchObject({ custodian: 'parent', toOn: day(ago(1)), version: before.version + 1 });
    expect(after.custodianPersonName).toMatch(/\S/);
    const stale = await api()
      .put(custodyUrl(s['relative']))
      .set(await as('caseworker'))
      .set('If-Match', String(before.version))
      .send({ childPersonId: s['child'], custodian: 'parent', fromOn: day(ago(10)) })
      .expect(409);
    expect(stale.body.details[0].code).toBe('STALE_VERSION');
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action = 'court.custody-updated'`,
      [s['case']],
    );
    expect(audit).toHaveLength(1);
  });

  it('refuses an edit that overlaps another period of the child, and an end before the start', async () => {
    await readAgencyVersion();
    const overlap = await api()
      .put(custodyUrl(s['agency']))
      .set(await as('caseworker'))
      .set('If-Match', agencyVersion)
      .send({ childPersonId: s['child'], custodian: 'agency', fromOn: day(ago(30)), toOn: day(ago(5)) })
      .expect(422);
    expect(overlap.body.details[0].code).toBe('OVERLAP');
    const backwards = await api()
      .put(custodyUrl(s['agency']))
      .set(await as('caseworker'))
      .set('If-Match', agencyVersion)
      .send({ childPersonId: s['child'], custodian: 'agency', fromOn: day(ago(30)), toOn: day(ago(40)) })
      .expect(422);
    expect(backwards.body.details[0].code).toBe('BEFORE_START');
  });

  it('only the family worker or supervisor changes custody; a record of another case is not found', async () => {
    await readAgencyVersion();
    await api()
      .put(custodyUrl(s['agency']))
      .set(await as('director'))
      .set('If-Match', agencyVersion)
      .send({ childPersonId: s['child'], custodian: 'agency', fromOn: day(ago(30)) })
      .expect(403);
    await api()
      .delete(custodyUrl(s['agency']))
      .set(await as('director'))
      .set('If-Match', agencyVersion)
      .send({ reason: 'SYN mistake' })
      .expect(403);
    await api()
      .delete(`/api/v1/court/cases/${s['child']}/custody/${s['agency']}`)
      .set(await as('caseworker'))
      .set('If-Match', agencyVersion)
      .send({ reason: 'SYN mistake' })
      .expect(404);
  });

  it('deletes a mistaken record with a reason: hidden, audited, and the child can be recorded again', async () => {
    await readAgencyVersion();
    await api()
      .delete(custodyUrl(s['agency']))
      .set(await as('caseworker'))
      .set('If-Match', agencyVersion)
      .send({})
      .expect(422);
    await api()
      .delete(custodyUrl(s['agency']))
      .set(await as('caseworker'))
      .set('If-Match', agencyVersion)
      .send({ reason: 'SYN: recorded for the wrong period' })
      .expect(200);
    const c = await court();
    expect(c.custody.map((x: CustodyRow) => x.id)).toEqual([s['relative']]);
    await api()
      .delete(custodyUrl(s['agency']))
      .set(await as('caseworker'))
      .set('If-Match', agencyVersion)
      .send({ reason: 'SYN again' })
      .expect(404);
    const audit = await tenantQuery<{ after: { reason: string } }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE entity_id = $1 AND action = 'court.custody-deleted'`,
      [s['case']],
    );
    expect(audit.map((a) => a.after.reason)).toEqual(['SYN: recorded for the wrong period']);
    // The deleted period no longer counts for the overlap rule.
    await api()
      .post(custodyUrl())
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'guardian', fromOn: day(ago(25)), toOn: day(ago(15)) })
      .expect(201);
  });

  it('pre-fills the chosen person’s address, phone and relationship to the child', async () => {
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/relationships`)
      .set(await as('caseworker'))
      .send({ personAId: s['parent'], personBId: s['child'], type: 'parent' })
      .expect(201);
    await api()
      .post(`/api/v1/persons/${s['parent']}/sections/addresses`)
      .set(await as('caseworker'))
      .send({
        type: 'home',
        line1: '7 SYN Lane',
        city: 'SYN Town',
        state: 'MN',
        postalCode: '55101',
        knownDanger: 'no',
        fromOn: day(ago(60)),
      })
      .expect(201);
    const c = await court();
    const parent = c.custodianPrefill.find((p: { personId: string }) => p.personId === s['parent']);
    expect(parent.address).toBe('7 SYN Lane, SYN Town, MN 55101');
    expect(parent.relationships).toEqual([{ childPersonId: s['child'], label: expect.stringMatching(/\S/) }]);
    expect(c.custodianPrefill.some((p: { personId: string }) => p.personId === s['child'])).toBe(false);
  });
});
