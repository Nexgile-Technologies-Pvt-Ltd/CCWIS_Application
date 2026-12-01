import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SIGNATURE } from './ive-signature-flow.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 171 (FD 12, FD 13; 42 U.S.C. 673, 673(d)): the case worker sends the Applicable Child
 * Assessment; the IV-E supervisor assigns; the specialist decides applicability; signed send and
 * signed approval. The adoption eligibility worksheet (opened by break the link, adoption.int.spec)
 * and the guardianship worksheet are determined and approved; an 18–21 redetermination is listed.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const chicago = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
const ACA = {
  agreementSignOn: '2026-10-01',
  inCare60: 'no',
  involuntaryCtw: 'yes',
  meetsMedical: 'yes',
  minorParent: 'no',
  canReturn: 'no',
  ssiMedical: 'no',
  factors: ['sibling-group'],
  effortsMade: 'yes',
  fosterParentTies: 'no',
  previousAa: 'no',
  currentFcEligible: 'yes',
  currentSsiEligible: 'no',
};

describe.skipIf(!url)('Title IV-E adoption and guardianship assistance', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const base = '/api/v1/eligibility/assistance';
  const view = async (id: string, who = 'ivespec') =>
    (
      await api()
        .get(`${base}/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  /** Assign, save the worksheet, determine, sign and send, sign and approve. */
  const work = async (id: string, answers: Record<string, unknown>, outcome: string) => {
    await api()
      .post(`${base}/${id}/transitions/assign`)
      .set(await as('ivesup'))
      .send({ specialistId: t.users['ivespec']!.id })
      .expect(201);
    const { version } = await view(id);
    await api()
      .put(`${base}/${id}/worksheet`)
      .set(await as('ivespec'))
      .set('If-Match', String(version))
      .send({ answers })
      .expect(200);
    await api()
      .post(`${base}/${id}/determine`)
      .set(await as('ivespec'))
      .expect(201);
    const v = await view(id);
    expect(v.outcome, JSON.stringify(v.components)).toBe(outcome);
    await api()
      .post(`${base}/${id}/transitions/submit`)
      .set(await as('ivespec'))
      .send({
        narrative: 'SYN: determination complete.',
        signature: SIGNATURE,
        signedOn: chicago(new Date()),
      })
      .expect(201);
    await api()
      .post(`${base}/${id}/review`)
      .set(await as('ivesup'))
      .send({ decision: 'approve' })
      .expect(422);
    await api()
      .post(`${base}/${id}/review`)
      .set(await as('ivesup'))
      .send({ decision: 'approve', signature: SIGNATURE, signedOn: chicago(new Date()) })
      .expect(201);
    expect((await view(id, 'ivesup')).status).toBe('approved');
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        casesup: ROLE_GRANTS['casesup']!,
        director: ROLE_GRANTS['director']!,
        ivespec: ROLE_GRANTS['ivespec']!,
        ivesup: ROLE_GRANTS['ivesup']!,
      },
      {
        intakeWorker: ['intake'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        supervisor: ['casesup'],
        director: ['director'],
        ivespec: ['ivespec'],
        ivesup: ['ivesup'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: services' })
      .expect(201);
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === 'investigation.case-request');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(201);
    s['case'] = (
      await api()
        .get(inv)
        .set(await as('caseworker'))
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.person SET us_citizen = 'yes', birth_date = '2016-04-01' WHERE id = $1`,
      [s['child']],
    );
  }, 180_000);

  afterAll(async () => {
    await t?.close();
  });

  it('the family worker sends the Applicable Child Assessment; the specialist decides it is applicable', async () => {
    const send = async (who: string, body: object, status: number) =>
      api()
        .post(base)
        .set(await as(who))
        .send({ program: 'adoption', caseId: s['case'], childPersonId: s['child'], ...body })
        .expect(status);
    await send('otherWorker', { aca: ACA }, 403);
    const missing = await send('caseworker', { aca: { ...ACA, inCare60: null } }, 422);
    expect(missing.body.details.map((d: { field: string }) => d.field)).toContain('inCare60');
    // Increment 183 (IVE-AA-10): no caseworker signature and date, no send.
    const unsigned = await send('caseworker', { aca: ACA }, 422);
    expect(unsigned.body.details.map((d: { field: string }) => d.field)).toEqual(['signature', 'signedOn']);
    // IVE-AA-6, AA-8: the send page's birth date, FFY age table and the recorded TPR.
    const [other] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `SELECT id FROM person.person WHERE id <> $1 LIMIT 1`,
      [s['child']],
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO court.parental_rights (id, agency_id, case_id, child_person_id, parent_person_id, status, effective_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'terminated', '2026-09-15', $5, $5)`,
      [t.agencyId, s['case'], s['child'], other!.id, t.users['caseworker']!.id],
    );
    const ctx = (
      await api()
        .get(`${base}/aca-context?caseId=${s['case']}&childPersonId=${s['child']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(ctx).toMatchObject({ child: { birthDate: '2016-04-01' }, tprOn: '2026-09-15', prior: null });
    expect(ctx.caseworkerName).not.toBe('');
    expect(ctx.ageTable).toContainEqual({ from: '2024-07-01', to: '2999-12-31', minAge: 0 });
    const returnable = await send(
      'caseworker',
      { aca: { ...ACA, canReturn: 'yes' }, signature: SIGNATURE, signedOn: '2026-10-01' },
      422,
    );
    expect(returnable.body.details[0]).toMatchObject({ field: 'canReturn' });
    s['aca'] = (
      await send('caseworker', { aca: ACA, signature: SIGNATURE, signedOn: '2026-10-01' }, 201)
    ).body.id;
    // Resubmission of Request (mapping rows 375–378): sent again before the supervisor has it.
    await send('caseworker', { aca: ACA }, 422);
    await send(
      'caseworker',
      { aca: { ...ACA, inCare60: 'yes' }, signature: SIGNATURE, signedOn: '2026-10-02' },
      201,
    );
    const rows = await api()
      .get(`${base}?program=adoption`)
      .set(await as('ivesup'))
      .expect(200);
    expect(rows.body.map((r: { kind: string }) => r.kind)).toEqual(['aca']);
    // IVE-AA-2: the dashboard's agency, jurisdiction, birth date and names for the search.
    expect(rows.body[0]).toMatchObject({
      agency: expect.any(String),
      child: { birthDate: '2016-04-01', givenName: expect.any(String), familyName: expect.any(String) },
      subsidyStartOn: null,
    });
    await work(s['aca']!, { afterFinalization: 'no' }, 'applicable');
    const v = await view(s['aca']!);
    expect(v.outcomeBasis).toMatchObject({ rule: 'age' });
    expect(v.caseworker).toMatchObject({ signedOn: '2026-10-01' });
    expect(v.resubmission).toMatchObject({ signedOn: '2026-10-02' });
    expect(v.aca).toMatchObject({ inCare60: 'yes' });
    // IVE-AA-11: any one criterion passing passes the component.
    expect(v.components[0]).toMatchObject({ key: 'applicability', result: 'pass' });
    expect(v.identity).toMatchObject({ birthDate: '2016-04-01', caseNumber: expect.any(String) });
    await send('caseworker', { aca: ACA, signature: SIGNATURE, signedOn: '2026-10-03' }, 422);
  });

  it('the adoption eligibility worksheet: all criteria pass is eligible reimbursable (S3-MX r154)', async () => {
    // Opened by break the link (adoption.int.spec); here on the same case and child for the worksheet.
    const [row] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO eligibility.assistance_determination (id, agency_id, case_id, child_person_id, program, kind, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'adoption', 'initial', 'to-be-assigned', 1, $4, $4) RETURNING id`,
      [t.agencyId, s['case'], s['child'], t.users['ivesup']!.id],
    );
    // Increment 272 (IVE-AA-16, ADR-014): the adoption subsidy agreement's signer dates and start.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type, start_on, signer1_signed_on, signer2_signed_on, director_signed_on, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'adoption', 'title-iv-e-adoption', '2026-10-21', '2026-10-02', '2026-10-02', '2026-10-03', 'review', 1, $4, $4)`,
      [t.agencyId, s['case'], s['child'], t.users['ivesup']!.id],
    );
    const v = await view(row!.id, 'ivesup');
    expect(v).toMatchObject({ formKey: 'ive.adoption-worksheet', acaStatus: 'applicable' });
    expect(v.inherited).toMatchObject({
      singleParent: false,
      parent1SignedOn: '2026-10-02',
      parent2SignedOn: '2026-10-02',
      agencySignedOn: '2026-10-03',
      assistanceStartOn: '2026-10-21',
    });
    // IVE-AA-25: Section C carries the ACA date and status; Section B 4 is empty without IV-E foster care.
    expect(v.sectionC).toMatchObject({ acaDate: '2026-10-02', acaStatus: 'applicable' });
    expect(v.sectionB4).toBeNull();
    await work(
      row!.id,
      {
        finalizedOn: '2026-10-20',
        // The signature dates are inherited from the agreement (IVE-AA-16).
        factors: ['sibling-group'],
        effortsMade: 'yes',
        tprBoth: 'yes',
      },
      'eligible-reimbursable',
    );
  });

  it('guardianship assistance: sent by the family worker, determined, approved; an 18–21 redetermination follows', async () => {
    const sent = await api()
      .post(base)
      .set(await as('caseworker'))
      .send({ program: 'guardianship', caseId: s['case'], childPersonId: s['child'] })
      .expect(201);
    // Increment 272: the guardians' Agreement Signed Dates come from the guardianship agreement.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type, signer1_signed_on, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'guardianship', 'title-iv-e-guardianship', '2026-10-01', 'review', 1, $4, $4)`,
      [t.agencyId, s['case'], s['child'], t.users['ivesup']!.id],
    );
    // A youth who turned 18 last month: the first 18–21 redetermination is due.
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 18);
    birth.setUTCMonth(birth.getUTCMonth() - 1);
    await tenantQuery(t.pool, t.agencyId, `UPDATE person.person SET birth_date = $2 WHERE id = $1`, [
      s['child'],
      birth.toISOString().slice(0, 10),
    ]);
    await work(
      sent.body.id,
      {
        homeApprovalOn: '2025-01-01',
        decreeAt: '2026-10-15T10:00',
        primaryIsRelative: 'yes',
        primarySafetyFbiOn: '2025-01-02',
        primarySafetyStateOn: '2025-01-02',
        primarySafetyRegistryOn: '2025-01-02',
        removedPursuant: 'yes',
        removalType: 'court-order',
        fcEligible6Months: 'yes',
      },
      'eligible-reimbursable',
    );
    const all = (
      await api()
        .get(`${base}?program=guardianship`)
        .set(await as('ivesup'))
        .expect(200)
    ).body as { id: string; kind: string; status: string }[];
    const redet = all.find((r) => r.kind === 'redetermination');
    expect(redet).toMatchObject({ status: 'in-progress' });
    await api()
      .post(`${base}/${redet!.id}/determine`)
      .set(await as('ivespec'))
      .expect(201);
    // No current education, employment or medical condition on the person record (S3-MX r151).
    const r = await view(redet!.id);
    expect(r.outcome).toBe('ineligible');
    // IVE-AA-32 and GAP-3: the 18–21 detail lists and the client information.
    expect(r.extendedDetails).toEqual({ disability: [], education: [], employment: [], barrier: [] });
    expect(r.identity).toMatchObject({ guardian: null, birthDate: expect.any(String) });
  });
});
