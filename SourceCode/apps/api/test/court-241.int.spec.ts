import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, DAY, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 241 (OOH-11 to OOH-15; spec part B §B2): the Court Petition ID entered after filing,
 * court case numbers recorded once, hearings scheduled under a court case, the 30-day banner, the
 * Update Hearing rules (Scheduled, per-client no further involvement, another hearing Yes/No) and the
 * custody values Shelter care order to agency, then Committed to the agency. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);
const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const BANNER = 'You have an upcoming hearing within the next 30 days, and have not yet filed the petition';

interface Hearing {
  id: string;
  type: string;
  status: string;
  courtCaseId: string | null;
  version: number;
  details: Record<string, unknown>;
}
interface Petition {
  id: string;
  type: string;
  docketNumber: string | null;
  version: number;
  hearings: Hearing[];
}

describe.skipIf(!url)('Increment 241: court petition, court case numbers and hearings', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const court = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/court/cases/${s['case']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const petition = async () =>
    (await court()).petitions.find((p: Petition) => p.id === s['petition']) as Petition;
  const hearingById = async (id: string) => (await petition()).hearings.find((h) => h.id === id) as Hearing;
  const outcome = async (id: string, body: Record<string, unknown>, status = 201) =>
    api()
      .post(`/api/v1/court/hearings/${id}/outcome`)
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
    const opened = await openCase(api, as, t.users, 'Courtcasefield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    const r = await api()
      .post(`/api/v1/court/cases/${s['case']}/petitions`)
      .set(await as('caseworker'))
      .send({
        childPersonIds: [s['child']],
        type: 'shelter',
        filedOn: day(ago(1)),
        court: 'SYN Juvenile Court',
        details: { childAttorney: 'SYN Attorney One', ldssAttorney: 'SYN Attorney Two' },
      })
      .expect(201);
    s['petition'] = r.body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('records a Shelter petition without a Court Petition ID and gives the help text', async () => {
    const c = await court();
    const p = await petition();
    expect(p).toMatchObject({ type: 'shelter', docketNumber: null });
    expect(typeof p.version).toBe('number');
    expect(c.petitionHelp).toMatch(/within 24 hours or the next business day/);
  });

  it('records court case numbers once per client, with their checks', async () => {
    const post = async (body: Record<string, unknown>, status: number, who = 'caseworker') =>
      api()
        .post(`/api/v1/court/cases/${s['case']}/court-cases`)
        .set(await as(who))
        .send(body)
        .expect(status);
    const child = await post(
      { clientPersonId: s['child'], courtCaseNumber: 'SYN-CC-241-1', startOn: day(ago(1)) },
      201,
    );
    s['courtCase'] = child.body.id;
    const parent = await post(
      { clientPersonId: s['parent'], courtCaseNumber: 'SYN-CC-241-2', startOn: day(ago(1)) },
      201,
    );
    s['parentCourtCase'] = parent.body.id;
    const dup = await post(
      { clientPersonId: s['child'], courtCaseNumber: 'SYN-CC-241-1', startOn: day(ago(1)) },
      422,
    );
    expect(dup.body.details[0].code).toBe('DUPLICATE');
    const backwards = await post(
      {
        clientPersonId: s['child'],
        courtCaseNumber: 'SYN-CC-241-3',
        startOn: day(ago(1)),
        endOn: day(ago(5)),
      },
      422,
    );
    expect(backwards.body.details[0].code).toBe('BEFORE_START');
    const stranger = await post(
      { clientPersonId: s['petition'], courtCaseNumber: 'SYN-CC-241-4', startOn: day(ago(1)) },
      422,
    );
    expect(stranger.body.details[0].code).toBe('NOT_ON_CASE');
    await post(
      { clientPersonId: s['child'], courtCaseNumber: 'SYN-CC-241-5', startOn: day(ago(1)) },
      403,
      'director',
    );
    const list = await api()
      .get(`/api/v1/court/cases/${s['case']}/court-cases`)
      .set(await as('caseworker'))
      .expect(200);
    expect(list.body.map((x: { courtCaseNumber: string }) => x.courtCaseNumber)).toEqual([
      'SYN-CC-241-1',
      'SYN-CC-241-2',
    ]);
    expect(list.body[0].clientName).toMatch(/\S/);
    expect((await court()).courtCases).toHaveLength(2);
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action = 'court.court-case-recorded'`,
      [s['case']],
    );
    expect(audit).toHaveLength(2);
  });

  it('schedules a hearing under a court case of a petition client, and shows the 30-day banner', async () => {
    const schedule = async (body: Record<string, unknown>, status: number) =>
      api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send(body)
        .expect(status);
    // The parent is not named on this petition: their court case number does not fit it.
    const wrong = await schedule(
      { type: 'shelter', scheduledAt: ahead(10), courtCaseId: s['parentCourtCase'] },
      422,
    );
    expect(wrong.body.details[0].code).toBe('NOT_THIS_PETITION');
    const r = await schedule(
      {
        type: 'shelter',
        scheduledAt: ahead(10),
        courtCaseId: s['courtCase'],
        details: { noticeSentOn: day(ago(1)), changeOfPermanency: true },
      },
      201,
    );
    s['hearing'] = r.body.id;
    const h = await hearingById(r.body.id);
    expect(h).toMatchObject({ courtCaseId: s['courtCase'], status: 'scheduled' });
    expect(h.details).toMatchObject({ changeOfPermanency: true });
    const c = await court();
    expect(c.hearingAlerts).toEqual([{ message: BANNER, tone: 'warning', hearingIds: [s['hearing']] }]);
  });

  it('enters the Court Petition ID later (If-Match), which clears the banner', async () => {
    const before = await petition();
    const r = await api()
      .put(`/api/v1/court/petitions/${s['petition']}`)
      .set(await as('caseworker'))
      .set('If-Match', String(before.version))
      .send({ docketNumber: 'SYN-PET-241' })
      .expect(200);
    expect(r.body.docketNumber).toBe('SYN-PET-241');
    const after = await petition();
    expect(after.version).toBe(before.version + 1);
    expect(((await court()).hearingAlerts as unknown[]).length).toBe(0);
    const stale = await api()
      .put(`/api/v1/court/petitions/${s['petition']}`)
      .set(await as('caseworker'))
      .set('If-Match', String(before.version))
      .send({ docketNumber: 'SYN-PET-X' })
      .expect(409);
    expect(stale.body.details[0].code).toBe('STALE_VERSION');
  });

  it('applies the Update Hearing rules, and Scheduled keeps the hearing to be held', async () => {
    const id = s['hearing']!;
    const noType = await outcome(id, { status: 'scheduled', details: { hearingTypes: [] } }, 422);
    expect(noType.body.details[0].code).toBe('REQUIRED');
    const noNext = await outcome(id, { status: 'held', anotherHearing: 'yes' }, 422);
    expect(noNext.body.details[0].field).toBe('nextHearing');
    const notClient = await outcome(
      id,
      { status: 'scheduled', details: { noFurtherInvolvementPersonIds: [s['parent']] } },
      422,
    );
    expect(notClient.body.details[0].code).toBe('NOT_ON_PETITION');
    await outcome(id, {
      status: 'scheduled',
      note: 'SYN notes before the hearing',
      details: { hearingTypes: ['shelter'], magistrate: 'SYN Magistrate', county: 'SYN County' },
    });
    const h = await hearingById(id);
    expect(h).toMatchObject({ status: 'scheduled' });
    expect(h.details).toMatchObject({ magistrate: 'SYN Magistrate', changeOfPermanency: true });
  });

  it('concludes the hearing with another hearing scheduled under the same court case', async () => {
    // A concluded hearing is held today at the latest: schedule one that is due now.
    const r = await api()
      .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
      .set(await as('caseworker'))
      .send({ type: 'shelter', scheduledAt: ago(0), courtCaseId: s['courtCase'] })
      .expect(201);
    await outcome(r.body.id, {
      status: 'held',
      anotherHearing: 'yes',
      note: 'SYN shelter care granted',
      details: { hearingTypes: ['shelter'], noFurtherInvolvementPersonIds: [s['child']] },
      nextHearing: { scheduledAt: ahead(25), type: 'adjudicatory' },
    });
    const p = await petition();
    const held = p.hearings.find((x) => x.id === r.body.id)!;
    expect(held).toMatchObject({ status: 'held' });
    expect(held.details).toMatchObject({
      noFurtherInvolvement: true,
      noFurtherInvolvementPersonIds: [s['child']],
    });
    const next = p.hearings.find((x) => x.type === 'adjudicatory');
    expect(next).toMatchObject({ status: 'scheduled', courtCaseId: s['courtCase'] });
  });

  it('records shelter custody, ends it, then commits the child to the agency', async () => {
    const custody = `/api/v1/court/cases/${s['case']}/custody`;
    const shelter = await api()
      .post(custody)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'shelter-care-agency', fromOn: day(ago(20)) })
      .expect(201);
    await api()
      .put(`${custody}/${shelter.body.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(shelter.body.version))
      .send({
        childPersonId: s['child'],
        custodian: 'shelter-care-agency',
        fromOn: day(ago(20)),
        toOn: day(ago(2)),
      })
      .expect(200);
    await api()
      .post(custody)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'committed-agency', fromOn: day(ago(2)) })
      .expect(201);
    const rows = (await court()).custody as { custodian: string; fromOn: string; toOn: string | null }[];
    expect(rows.map((x) => [x.custodian, x.toOn])).toEqual([
      ['committed-agency', null],
      ['shelter-care-agency', day(ago(2))],
    ]);
  });
});
