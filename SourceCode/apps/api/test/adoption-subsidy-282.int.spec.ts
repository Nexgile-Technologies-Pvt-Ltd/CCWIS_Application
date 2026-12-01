import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adoptionSubsidyTenant,
  adoptiveHousehold,
  approvedPlanning,
  dateAgo,
  stepper,
} from './adoption-subsidy-282.js';
import { SYN_SIGNATURE } from './gap-agreement-274.js';
import { openCase } from './oohc-flow.js';
import { tenantQuery } from './support.js';

/**
 * Increment 282 (ADP3-23…3-33, ADP3-35…3-42, ADP4-22, ADP4-38 part; Q10; D7): the adoption subsidy
 * stop. The agreement waits for the approved adoption planning; its start is the first payment day
 * (today by default) and its end the 18th birthday; the adoptive parents come from the adoptive
 * family's provider; the submit guards name every missing field ("Child placed by" is required, D7);
 * the supervisor approves or denies it from the inbox; the approved agreement completes the stop and
 * lets break the link go on (stop order v3); a rate cap is read from the birth record after the
 * agreement moved to the adoption case. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type Stop = { key: string; done: boolean; locked: boolean; waitingFor: string[] };

describe.skipIf(!url)('Adoption subsidy stop (increment 282)', () => {
  let c: Awaited<ReturnType<typeof adoptionSubsidyTenant>>;
  let id = '';
  const base = '/api/v1/finance';
  const view = async (who = 'caseworker') =>
    (
      await c
        .api()
        .get(`${base}/cases/${c.s['case']}/adoption-subsidy-agreements?childPersonId=${c.s['child']}`)
        .set(await c.as(who))
        .expect(200)
    ).body;
  const create = async (status = 201) => {
    const res = await c
      .api()
      .post(`${base}/cases/${c.s['case']}/adoption-subsidy-agreements`)
      .set(await c.as('caseworker'))
      .send({ childPersonId: c.s['child'] });
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const put = async (body: object, status = 200) => {
    const a = (await view()).agreements[0];
    const res = await c
      .api()
      .put(`${base}/adoption-subsidy-agreements/${a.id}`)
      .set(await c.as('caseworker'))
      .set('If-Match', String(a.version))
      .send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const submit = async (status = 201) => {
    const res = await c
      .api()
      .post(`${base}/adoption-subsidy-agreements/${id}/transitions/submit`)
      .set(await c.as('caseworker'));
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const inbox = async () =>
    (
      await c
        .api()
        .get('/api/v1/work/approvals')
        .set(await c.as('supervisor'))
        .expect(200)
    ).body.find((a: { kind: string }) => a.kind === 'finance.subsidy-agreement');
  const decide = async (row: { id: string; version: number }, decision: string, note?: string) =>
    c
      .api()
      .post(`/api/v1/work/approvals/${row.id}/decide`)
      .set(await c.as('supervisor'))
      .set('If-Match', String(row.version))
      .send({ decision, ...(note ? { note } : {}) });
  const stop = (v: { stops: Stop[] }, key: string) => v.stops.find((x) => x.key === key)!;
  const complete = {
    agreementType: 'title-iv-e-adoption',
    startOn: dateAgo(1),
    offered: true,
    offerAcceptedOn: dateAgo(20),
    signer1SignedOn: dateAgo(30),
    signer2SignedOn: dateAgo(30),
    directorSignedOn: dateAgo(30),
    signatures: {
      signer1: { method: 'drawn', dataUrl: SYN_SIGNATURE },
      signer2: { method: 'drawn', dataUrl: SYN_SIGNATURE },
      director: { method: 'typed', typedName: 'SYN Director Designee' },
    },
    onlyIfSubsidyPaid: true,
    comments: 'SYN: the family asked for the subsidy at the matching review.',
    placedFrom: 'within-state',
  };

  beforeAll(async () => {
    c = await adoptionSubsidyTenant();
  });
  afterAll(async () => {
    await c?.t.close();
  });

  it('waits for the approved adoption planning (stop order), then drafts with today and the 18th birthday', async () => {
    const early = await create(422);
    expect(JSON.stringify(early)).toContain('STOP_LOCKED');
    expect(early.message).toBe('Complete the adoption planning first.');
    let v = await stepper(c);
    expect(stop(v, 'break-the-link').waitingFor).toEqual(['Adoption planning', 'Adoption subsidy']);
    await approvedPlanning(c);
    await adoptiveHousehold(c);
    const empty = await view();
    expect(empty.types).toEqual([
      'title-iv-e-adoption-medicaid-only',
      'title-iv-e-adoption-non-recurring-only',
      'state-adoption',
      'title-iv-e-adoption',
    ]);
    expect(empty.defaults.provider).toMatchObject({
      id: c.s['provider'],
      providerId: c.s['providerExternalId'],
      caregiver1: 'SYN Avery Larchmont',
      caregiver2: 'SYN Jordan Larchmont',
    });
    const created = await create();
    id = created.id;
    expect(created).toMatchObject({
      program: 'adoption',
      status: 'incomplete',
      startOn: empty.defaults.startOn,
      endOn: empty.defaults.endOn,
      provider1RefId: c.s['provider'],
    });
    expect(created.endOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await create(422);
    const a = (await view()).agreements[0];
    // ADP3-25: Adoptive parent 1 and 2 with the provider IDs (one home, both caregivers).
    expect(a).toMatchObject({
      parent1: 'SYN Avery Larchmont',
      parent2: 'SYN Jordan Larchmont',
      provider2Id: c.s['providerExternalId'],
    });
    v = await stepper(c);
    expect(stop(v, 'adoption-subsidy')).toMatchObject({ done: false, locked: false });
    expect(v.subsidy).toMatchObject({ id, status: 'incomplete' });
  });

  it('names every missing field on submit (D7: child placed by) and refuses wrong values', async () => {
    const missing = await submit(422);
    const fields = missing.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        'agreementType',
        'placedBy',
        'signer1SignedOn',
        'directorSignedOn',
        'signatures.signer1',
        'signatures.director',
      ]),
    );
    expect(fields).not.toContain('signer2SignedOn');
    expect(missing.details.find((d: { field: string }) => d.field === 'placedBy').message).toBe(
      'Choose who placed the child.',
    );
    await put({ signer1SignedOn: '2099-01-01' }, 422);
    await put({ offerAcceptedOn: '2099-01-01' }, 422);
    await put({ startOn: '2099-12-31' }, 422);
    await put({ agreementType: 'title-iv-e-guardianship' }, 422);
    await put({ placedBy: 'not-a-value' }, 422);
    await put({ signatures: { director: { method: 'typed', typedName: 'x' } } }, 422);
    // A single parent adoption has no second parent, date or signature.
    const single = await put({ ...complete, singleParent: true });
    expect(single).toMatchObject({ singleParent: true, signer2SignedOn: null, provider2RefId: null });
    expect(single.signatures.signer2).toBeUndefined();
    expect((await view()).agreements[0].parent2).toBeNull();
    const two = await put({ singleParent: false, signer2SignedOn: dateAgo(30) });
    expect(two.signer2SignedOn).toBe(dateAgo(30));
    expect((await submit(422)).details.map((d: { field: string }) => d.field)).toEqual(['placedBy']);
  });

  it('sends for approval; the supervisor sees every value, denies with a reason, then approves (ADP3-29…3-33)', async () => {
    await put({ placedBy: 'title-iv-e-agency' });
    expect((await submit()).message).toBe('Subsidy agreement submitted successfully.');
    await put({ comments: 'SYN: too late' }, 422);
    let row = await inbox();
    expect(row).toMatchObject({
      group: 'guardianship-adoption',
      event: 'Adoption subsidy agreement review',
      link: `/app/casework/cases/${c.s['case']}/adoption/${c.s['adoption']}/adoption-subsidy/agreement`,
      comments: 'Adoption subsidy agreement submitted for review',
    });
    let v = await stepper(c);
    expect(v.pendingApprovals).toContainEqual(
      expect.objectContaining({ label: 'Adoption subsidy agreement review', stop: 'adoption-subsidy' }),
    );
    expect((await view()).agreements[0].approval).toBeNull();
    const sup = (await view('supervisor')).agreements[0];
    expect(sup).toMatchObject({
      approval: { id: row.id },
      agreementType: 'title-iv-e-adoption',
      placedFrom: 'within-state',
      placedBy: 'title-iv-e-agency',
      onlyIfSubsidyPaid: true,
      offered: true,
      signatures: { signer1: { dataUrl: SYN_SIGNATURE }, director: { typedName: 'SYN Director Designee' } },
    });
    expect(sup.checks.every((x: { met: boolean }) => x.met)).toBe(true);
    expect((await decide(row, 'return')).status).toBeGreaterThanOrEqual(400);
    expect((await decide(row, 'return', 'SYN: the start date is not the first payment day.')).status).toBe(
      201,
    );
    expect((await view()).agreements[0]).toMatchObject({ status: 'denied' });
    await put({ startOn: dateAgo(2) });
    await submit();
    row = await inbox();
    const approved = await decide(row, 'approve');
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    expect(JSON.stringify(approved.body)).toContain('Subsidy agreement approved successfully.');
    expect((await view()).agreements[0]).toMatchObject({
      status: 'approved',
      startOn: dateAgo(2),
      decidedByName: expect.any(String),
    });
    v = await stepper(c);
    expect(stop(v, 'adoption-subsidy').done).toBe(true);
    expect(stop(v, 'break-the-link')).toMatchObject({ locked: false, waitingFor: [] });
    // Increment 287 (found by the live walk): the Break the link view reads the same stop state.
    expect((v as unknown as { breakLink: unknown }).breakLink).toMatchObject({
      locked: false,
      waitingFor: [],
    });
    // ADP4-9, ADP4-22: the placement exit may not pass the agreement start (the exit guard's source).
    const exitOptions = await c
      .api()
      .get(`/api/v1/casework/placements/${c.s['placement']}/exit-options`)
      .set(await c.as('caseworker'))
      .expect(200);
    expect(exitOptions.body.agreementStartOn).toBe(dateAgo(2));
  });

  it('the subsidy rates read the agreement; after the move the cap comes from the birth record (Q10)', async () => {
    const rates = async (caseId: string, child: string) =>
      (
        await c
          .api()
          .get(`${base}/cases/${caseId}/subsidy-rates?childPersonId=${child}&program=adoption`)
          .set(await c.as('caseworker'))
          .expect(200)
      ).body;
    const before = await rates(c.s['case']!, c.s['child']!);
    expect(before.agreement).toMatchObject({ id, startOn: dateAgo(2) });
    expect(before.defaults).toMatchObject({ beginOn: dateAgo(2) });
    const cap = before.cap.capCents;
    expect(cap).toEqual(expect.any(Number));
    // Break the link moves the agreement to the adoption case and the new person record (increment
    // 272): simulated here on a second case, which has no placements.
    const other = await openCase(c.api, c.as, c.t.users, 'Movedfield');
    const q = (text: string, params: unknown[]) => tenantQuery(c.t.pool, c.t.agencyId, text, params);
    await q(`UPDATE casework.adoption SET new_person_id = $2, adoption_case_id = $3 WHERE id = $1`, [
      c.s['adoption'],
      other.child,
      other.caseId,
    ]);
    await q(
      `UPDATE finance.subsidy_agreement SET case_id = $2, child_person_id = $3, origin_case_id = $4 WHERE id = $1`,
      [id, other.caseId, other.child, c.s['case']],
    );
    const after = await rates(other.caseId, other.child);
    expect(after.agreement).toMatchObject({ id });
    expect(after.cap.capCents).toBe(cap);
  });
});
