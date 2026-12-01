import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completeAgreement, SYN_SIGNATURE } from './gap-agreement-274.js';
import { ago, dateAgo, gapTenant } from './gap-setup-274.js';
import { stepMap } from './guardianship-steps-268.js';
import { tenantQuery } from './support.js';

/**
 * Increment 274 (GAP1-33…1-41, GAP1-47, GAP2-6; defects D2, D3, D4; Q8): the guardianship agreement
 * step. The family worker drafts the agreement after the application is approved; its end date is
 * the child's 18th birthday; the submit guards name every missing field ("Please add a signature.");
 * the case supervisor approves or denies it; approval opens and links the IV-E guardianship
 * determination; the order of custody and guardianship sets its start. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Guardianship agreement step (increment 274)', () => {
  let g: Awaited<ReturnType<typeof gapTenant>>;
  let id = '';
  const base = () => `/api/v1/finance`;
  const view = async (who = 'caseworker') =>
    (
      await g
        .api()
        .get(`${base()}/cases/${g.s['case']}/subsidy-agreements?program=guardianship`)
        .set(await g.as(who))
        .expect(200)
    ).body;
  const steps = async () =>
    (
      await g
        .api()
        .get(`/api/v1/casework/guardianships/${g.s['guardianship']}/steps`)
        .set(await g.cw())
        .expect(200)
    ).body;
  const put = async (body: object, status = 200) => {
    const a = (await view()).agreements[0];
    const res = await g
      .api()
      .put(`${base()}/subsidy-agreements/${a.id}`)
      .set(await g.cw())
      .set('If-Match', String(a.version))
      .send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const submit = async (status = 201) => {
    const res = await g
      .api()
      .post(`${base()}/subsidy-agreements/${id}/transitions/submit`)
      .set(await g.cw());
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const inbox = async (who = 'supervisor') =>
    (
      await g
        .api()
        .get('/api/v1/work/approvals')
        .set(await g.as(who))
        .expect(200)
    ).body.find((a: { kind: string }) => a.kind === 'finance.subsidy-agreement');

  beforeAll(async () => {
    g = await gapTenant();
  });
  afterAll(async () => {
    await g?.t.close();
  });

  it('waits for the approved application, then drafts with the 18th birthday as the end', async () => {
    const draft = { childPersonId: g.s['child'] };
    const early = await g
      .api()
      .post(`${base()}/cases/${g.s['case']}/subsidy-agreements`)
      .set(await g.cw())
      .send(draft);
    expect(early.status).toBe(422);
    expect(early.body.message).toBe('Complete the application first.');
    await g
      .api()
      .post(`/api/v1/casework/guardianships/${g.s['guardianship']}/application/submit`)
      .set(await g.cw())
      .expect(201);
    await g.approve('casework.gap-application');
    let st = await steps();
    expect(stepMap(st)).toMatchObject({
      agreement: ['not-started', null],
      disclosure: ['not-started', 'Complete the agreement first.'],
    });
    const created = await g
      .api()
      .post(`${base()}/cases/${g.s['case']}/subsidy-agreements`)
      .set(await g.cw())
      .send(draft);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    id = created.body.id;
    const birth = st.rail.child.birthDate as string;
    expect(created.body).toMatchObject({
      status: 'incomplete',
      program: 'guardianship',
      startOn: null,
      endOn: `${Number(birth.slice(0, 4)) + 18}${birth.slice(4)}`,
    });
    // One open agreement per child.
    await g
      .api()
      .post(`${base()}/cases/${g.s['case']}/subsidy-agreements`)
      .set(await g.cw())
      .send(draft)
      .expect(422);
    const v = await view();
    expect(v.types).toEqual(['title-iv-e-guardianship', 'state-guardianship']);
    expect(v.canEdit).toBe(true);
    // The payees fix: the guardian's provider (the application's) is provider 1 from the draft on.
    expect(v.agreements[0].payees).toEqual([
      { position: 1, id: expect.any(String), providerId: 'SYN-PRV-274', name: 'SYN Kin Home Aspen' },
    ]);
    expect(v.agreements[0].checks.map((c: { met: boolean }) => c.met)).toEqual([false, false, false]);
    st = await steps();
    expect(stepMap(st).agreement).toEqual(['in-progress', null]);
    expect(st.rail.agreement).toMatchObject({ id, status: 'incomplete', startOn: null });
  });

  it('names every missing field on submit and refuses wrong values (GAP1-35, D2)', async () => {
    const missing = await submit(422);
    const fields = missing.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        'agreementType',
        'checklist.tanf',
        'signer1SignedOn',
        'directorSignedOn',
        'signatures.signer1',
        'signatures.director',
      ]),
    );
    expect(missing.details.find((d: { field: string }) => d.field === 'signatures.signer1').message).toBe(
      'Please add a signature.',
    );
    expect(fields).not.toContain('signatures.signer2');
    await put({ signer1SignedOn: '2099-01-01' }, 422);
    await put({ checklistAnswers: { tanf: 'maybe' } }, 422);
    await put({ signatures: { signer1: { method: 'drawn', dataUrl: 'data:text/html;base64,AAAA' } } }, 422);
    await put({ agreementType: 'title-iv-e-adoption' });
    const wrongType = await submit(422);
    expect(wrongType.details[0]).toMatchObject({
      field: 'agreementType',
      message: 'This agreement type is not for guardianship.',
    });
    // GAP1-34: "Yes" to cash assistance asks the amount, the income-assistance agency and child support.
    await put({ ...completeAgreement(dateAgo(3), dateAgo(4)), checklistAnswers: { tanf: 'yes' } });
    const checklist = (await submit(422)).details.map((d: { field: string }) => d.field);
    expect(checklist).toEqual(
      expect.arrayContaining([
        'checklist.tanfAmountCents',
        'checklist.incomeAgencyNotified',
        'checklist.childSupportNotified',
      ]),
    );
    expect(checklist).not.toContain('checklist.incomeAgencyNotifiedOn');
  });

  it('sends for approval; the supervisor sees every saved value and decides (GAP1-36…1-41, D4)', async () => {
    const saved = await put(completeAgreement(dateAgo(3), dateAgo(4)));
    expect(saved.signatures.signer1).toMatchObject({ method: 'drawn', dataUrl: SYN_SIGNATURE });
    expect(saved.signatures.director).toMatchObject({ method: 'typed', typedName: 'SYN Director Designee' });
    await submit();
    await put({ signer2SignedOn: null }, 422);
    const row = await inbox();
    expect(row).toMatchObject({
      group: 'guardianship-adoption',
      event: 'Guardianship agreement review',
      link: `/app/casework/cases/${g.s['case']}/guardianship/${g.s['guardianship']}/agreement`,
      comments: 'Guardianship agreement submitted for review',
    });
    let st = await steps();
    expect(stepMap(st).agreement).toEqual(['review', null]);
    expect(st.rail.pending).toMatchObject([{ step: 'agreement', label: 'Guardianship agreement review' }]);
    // The worker cannot decide; the supervisor sees every value and the decision.
    expect((await view()).agreements[0].approval).toBeNull();
    const sup = (await view('supervisor')).agreements[0];
    expect(sup.approval).toMatchObject({ id: row.id });
    expect(sup).toMatchObject({
      signer1SignedOn: dateAgo(3),
      checklistAnswers: {
        tanf: 'yes',
        tanfAmountCents: 25000,
        incomeAgencyNotifiedOn: dateAgo(4),
        caregiverToldChildSupport: 'yes',
        childSupportNotified: 'yes',
      },
      signatures: { signer1: { dataUrl: SYN_SIGNATURE } },
      submittedByName: expect.any(String),
    });
    expect(sup.checks.every((c: { met: boolean }) => c.met)).toBe(true);
    const decide = (decision: string, note?: string) =>
      g.as('supervisor').then((h) =>
        g
          .api()
          .post(`/api/v1/work/approvals/${row.id}/decide`)
          .set(h)
          .set('If-Match', String(row.version))
          .send({ decision, ...(note ? { note } : {}) }),
      );
    expect((await decide('return')).status).toBeGreaterThanOrEqual(400);
    expect((await decide('return', 'SYN: the director date is wrong.')).status).toBe(201);
    const denied = (await view()).agreements[0];
    expect(denied).toMatchObject({ status: 'denied', decisionNote: 'SYN: the director date is wrong.' });
    st = await steps();
    expect(stepMap(st).agreement).toEqual(['returned', null]);
    // Corrected and sent again; approved by the supervisor (not the sender).
    await put({ directorSignedOn: dateAgo(2) });
    await submit();
    await g.approve('finance.subsidy-agreement', 'supervisor');
    const approved = (await view()).agreements[0];
    expect(approved).toMatchObject({ status: 'approved', startOn: null, decidedByName: expect.any(String) });
    expect(approved.payees.map((p: { providerId: string }) => p.providerId)).toEqual(['SYN-PRV-274']);
    const [paid] = await tenantQuery<{ provider1_ref_id: string | null; provider2_ref_id: string | null }>(
      g.t.pool,
      g.t.agencyId,
      'SELECT provider1_ref_id, provider2_ref_id FROM finance.subsidy_agreement WHERE id = $1',
      [approved.id],
    );
    expect(paid).toEqual({ provider1_ref_id: approved.payees[0].id, provider2_ref_id: null });
    // Q8 (a): the IV-E guardianship determination is opened and linked.
    expect(approved.iveDeterminationId).toEqual(expect.any(String));
    const ive = await tenantQuery<{ program: string; kind: string; child_person_id: string }>(
      g.t.pool,
      g.t.agencyId,
      'SELECT program, kind, child_person_id FROM eligibility.assistance_determination WHERE id = $1',
      [approved.iveDeterminationId],
    );
    expect(ive[0]).toMatchObject({ program: 'guardianship', kind: 'initial', child_person_id: g.s['child'] });
    st = await steps();
    expect(stepMap(st)).toMatchObject({ agreement: ['approved', null], disclosure: ['not-started', null] });
    expect(st.rail.activity.map((a: { event: string }) => a.event)).toEqual(
      expect.arrayContaining(['Agreement sent for approval', 'Agreement approved']),
    );
  });

  it('starts on the order of custody and guardianship once it is recorded (D3)', async () => {
    const petition = (
      await g
        .api()
        .post(`/api/v1/court/cases/${g.s['case']}/petitions`)
        .set(await g.cw())
        .send({
          childPersonId: g.s['child'],
          type: 'guardianship',
          filedOn: dateAgo(9),
          court: 'SYN Circuit Court',
        })
        .expect(201)
    ).body.id;
    const hearing = (
      await g
        .api()
        .post(`/api/v1/court/petitions/${petition}/hearings`)
        .set(await g.cw())
        .send({ type: 'guardianship-review', scheduledAt: ago(2), judge: 'SYN Judge' })
        .expect(201)
    ).body.id;
    await g
      .api()
      .post(`/api/v1/court/hearings/${hearing}/outcome`)
      .set(await g.cw())
      .send({ status: 'held', heldAt: ago(2) })
      .expect(201);
    await g
      .api()
      .post(`/api/v1/court/hearings/${hearing}/order`)
      .set(await g.cw())
      .send({ orderedOn: dateAgo(1), type: 'guardianship-granted', bestInterest: true })
      .expect(201);
    expect((await view()).agreements[0].startOn).toBe(dateAgo(1));
    const st = await steps();
    expect(st.rail.agreement).toMatchObject({ status: 'approved', startOn: dateAgo(1) });
  });
});
