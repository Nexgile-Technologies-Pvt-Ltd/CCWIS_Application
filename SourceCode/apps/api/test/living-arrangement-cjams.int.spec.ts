import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, caseView, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 176 (CJAMS fidelity, FD 15 ¶204-282; MAP r216-260): living arrangements without a
 * removal, approved by the supervisor, overlap by family, hospitalization on approval. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)('Increment 176: CJAMS living arrangements', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const view = () => caseView(api, as, s['case']!);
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
    for (const [id, name, type, licence] of [
      ['SYN-PRV-11', 'SYN Kinship Home Hazel', 'kin-home', 'provisional'],
      ['SYN-PRV-12', 'SYN Foster Home Maple', 'foster-home', 'licensed'],
    ]) {
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 2, $6, $6)`,
        [t.agencyId, id, name, type, licence, t.users['supervisor']!.id],
      );
    }
    const opened = await openCase(api, as, t.users, 'Cjamsfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('living arrangements: without a removal, approved, overlap by family, hospitalization on approval', async () => {
    const la = `/api/v1/casework/cases/${s['case']}/living-arrangements`;
    const home = {
      childPersonId: s['child'],
      type: 'fathers-home',
      startAt: ago(30),
      primaryCaregiverPersonId: s['parent'],
      details: {
        caregiver1: 'SYN Caregiver',
        address: { line1: '1 SYN Way', state: 'MN', county: 'Demo County', zip: '55101' },
        luggage: { had: 'yes', newPurchased: 'no' },
      },
    };
    const badCaregiver = await api()
      .post(la)
      .set(await as('caseworker'))
      .send({ ...home, primaryCaregiverPersonId: s['child'] })
      .expect(422);
    expect(badCaregiver.body.details[0].code).toBe('NOT_A_CAREGIVER');
    const created = await api()
      .post(la)
      .set(await as('caseworker'))
      .send(home)
      .expect(201);
    expect(created.body).toMatchObject({ status: 'submitted', episodeId: null, childPersonId: s['child'] });
    expect((await decide(api, as, 'casework.living-arrangement')).status).toBe(201);
    // A mother's home may overlap a father's home (FD 15 ¶245); a second kin home may not.
    await api()
      .post(la)
      .set(await as('caseworker'))
      .send({ ...home, type: 'mothers-home', startAt: ago(29) })
      .expect(201);
    const kin = { childPersonId: s['child'], type: 'relative-fictive-kin', startAt: ago(28) };
    const noRelationship = await api()
      .post(la)
      .set(await as('caseworker'))
      .send(kin)
      .expect(422);
    expect(noRelationship.body.details[0].code).toBe('REQUIRED');
    await api()
      .post(la)
      .set(await as('caseworker'))
      .send({ ...kin, details: { relationshipToChild: 'grandparent' } })
      .expect(201);
    const kinOverlap = await api()
      .post(la)
      .set(await as('caseworker'))
      .send({ ...kin, startAt: ago(27), details: { relationshipToChild: 'aunt-uncle' } })
      .expect(422);
    expect(kinOverlap.body.details[0].code).toBe('OVERLAP');
    // A hospitalization needs its details; its health record waits for the supervisor (FD 15 ¶280).
    const er = { childPersonId: s['child'], type: 'er-medical', startAt: ago(20) };
    await api()
      .post(la)
      .set(await as('caseworker'))
      .send(er)
      .expect(422);
    const hospital = {
      hospitalName: 'SYN General Hospital',
      phone: '555-0100',
      erVisit: 'yes',
      erStartAt: ago(20),
      reason: 'allergic-reaction',
      overstay: 'yes',
      overstayStartOn: day(ago(18)),
      overstayReason: 'unable-to-return',
      // Increment 184 (OOH-51): the rest of the CJAMS block; the worker cannot set the derived type.
      type: 'psychiatric',
      roomPhone: '555-0101',
      hospitalAddress: {
        line1: '2 SYN Way',
        city: 'Demo City',
        state: 'MN',
        county: 'Demo County',
        zip: '55101',
      },
      daysMedicalNecessity: 3,
      inpatientAdmission: 'yes',
      admittedOn: day(ago(19)),
      discharged: 'yes',
      dischargedOn: day(ago(10)),
      placementAfterDischarge: 'current-placement',
      dischargeDiagnoses: 'SYN diagnosis text',
    };
    const stay = (
      await api()
        .post(la)
        .set(await as('caseworker'))
        .send({ ...er, details: { hospitalization: hospital } })
        .expect(201)
    ).body.id as string;
    const health = () =>
      tenantQuery<{ type: string }>(
        t.pool,
        t.agencyId,
        `SELECT type FROM person.health_record WHERE person_id = $1 AND type = 'hospitalization'`,
        [s['child']],
      );
    expect(await health()).toHaveLength(0);
    const overlap = await api()
      .post(la)
      .set(await as('caseworker'))
      .send({ ...er, type: 'inpatient-medical', startAt: ago(19), details: { hospitalization: hospital } })
      .expect(422);
    expect(overlap.body.details[0].code).toBe('OVERLAP');
    // Approve the mother's home and the kin home, then the stay.
    for (let i = 0; i < 3; i++)
      expect((await decide(api, as, 'casework.living-arrangement')).status).toBe(201);
    expect(await health()).toHaveLength(1);
    const c = await view();
    const row = c.livingArrangements.find((a: { id: string }) => a.id === stay);
    expect(row).toMatchObject({ status: 'active', statusLabel: 'Approved', removalId: null });
    expect(row.overstayDays).toBeGreaterThanOrEqual(17);
    // Increment 184 (OOH-51, OOH-52): the derived type, the length of stay, and a health record
    // that reads in labels with the ER visit, admission and discharge dates.
    expect(row.details.hospitalization).toMatchObject({
      type: 'medical',
      roomPhone: '555-0101',
      daysMedicalNecessity: 3,
      hospitalAddress: { city: 'Demo City', zip: '55101' },
      placementAfterDischarge: 'current-placement',
      dischargeDiagnoses: 'SYN diagnosis text',
    });
    expect(row.lengthOfStayDays).toBeGreaterThanOrEqual(19);
    const [record] = await tenantQuery<{ description: string; to_on: string | null }>(
      t.pool,
      t.agencyId,
      `SELECT description, to_on::text FROM person.health_record WHERE person_id = $1 AND type = 'hospitalization'`,
      [s['child']],
    );
    expect(record!.description).toContain('ER Medical at SYN General Hospital');
    expect(record!.description).toContain('type Medical');
    expect(record!.description).toContain('reason Allergic Reaction');
    expect(record!.description).toContain('overstay yes');
    expect(record!.description).toMatch(/ER visit \d{4}-\d{2}-\d{2}/);
    expect(record!.description).toContain(`admitted ${day(ago(19))}`);
    expect(record!.description).toContain(`discharged ${day(ago(10))}`);
    expect(record!.description).not.toContain('er-medical');
    expect(record!.to_on).toBe(day(ago(10)));
    // Documents of the hospitalization follow the case's read rule (CJAMS Documents grid).
    await api()
      .get('/api/v1/documents')
      .query({ subjectType: 'casework.living-arrangement', subjectId: stay })
      .set(await as('caseworker'))
      .expect(200);
  });
});
