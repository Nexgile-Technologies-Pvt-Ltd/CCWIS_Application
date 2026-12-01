import type request from 'supertest';
import { expect } from 'vitest';
import { createAdoptionCase } from './break-link-case-283.js';
import { adoptionCasePanels } from './adoption-case-284.js';

type Headers = Record<string, string>;
/** What the adoption suite hands over once the adoption is finalised and the exit is pending. */
export interface AdoptionContext {
  readonly api: () => ReturnType<typeof request>;
  readonly as: (user: string) => Promise<Headers>;
  readonly cw: () => Promise<Headers>;
  readonly approve: (kind: string) => Promise<void>;
  readonly adoption: () => Promise<{
    id: string;
    version: number;
    checks: { breakLink: { key: string; met: boolean }[] };
  }>;
  readonly s: Record<string, string>;
  readonly dateAgo: (days: number) => string;
  /** Increment 272: a query in the tenant (the subsidy agreement has no routes until 274). */
  readonly sql: (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;
}

/**
 * Increment 29 exit criterion (FD 07 §17–18; decisions Q29-1..4): breaking the link seals the birth
 * identity and the foster care case, opens a confidential adoption case under a new person record,
 * moves the adoption subsidy agreement (increment 272, ADR-014), hides the birth parent's link, and leaves the sealed
 * record readable with casework.sealed.read only.
 */
export async function breakTheLink(ctx: AdoptionContext): Promise<void> {
  const { api, as, cw, approve, adoption, s, dateAgo, sql } = ctx;
  // Increment 283: the case worker chosen in Route case (the family worker themselves).
  const workerId = s['worker']!;
  // The adoption subsidy agreement, still being drafted (increment 272: the subsidy model).
  const [row] = await sql(
    `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type, status, workflow_version, created_by, updated_by)
     SELECT gen_random_uuid(), agency_id, id, $2, 'adoption', 'state-adoption', 'incomplete', 1, created_by, created_by
       FROM casework.service_case WHERE id = $1 RETURNING id`,
    [s['case'], s['child']],
  );
  const agreement = row!['id'] as string;
  const link = (id: string) => '/api/v1/casework/adoptions/' + id + '/break-link';
  const a = await adoption();
  // Increment 38: the adoptive family facts AFCARS (h)(1), (h)(2) and (h)(13) need.
  const family = '/api/v1/casework/adoptions/' + a.id + '/family';
  // Every PUT here names the adoption's version (If-Match).
  await api()
    .put(family)
    .set(await cw())
    .set('If-Match', String(a.version))
    .send({ maritalStatus: 'engaged' })
    .expect(422);
  const facts = (
    await api()
      .put(family)
      .set(await cw())
      .set('If-Match', String(a.version))
      .send({ maritalStatus: 'married-couple', relationship: ['foster-parent'], jurisdiction: 'intra' })
      .expect(200)
  ).body;
  expect(facts).toMatchObject({
    adoptiveMaritalStatus: 'married-couple',
    adoptiveRelationship: ['foster-parent'],
    adoptionJurisdiction: 'intra',
  });
  // Still in care until the exit is approved.
  expect(a.checks.breakLink.find((c: { key: string }) => c.key === 'removal-ended')?.met).toBe(false);
  const recorded = await adoption();
  await api()
    .put(link(a.id))
    .set(await cw())
    .set('If-Match', String(recorded.version))
    .send({ courtOrderOn: '2099-01-01' })
    .expect(422);
  await api()
    .put(link(a.id))
    .set(await cw())
    .set('If-Match', String(recorded.version))
    .send({ courtOrderOn: dateAgo(1) })
    .expect(200);
  await api()
    .post(link(a.id) + '/submit')
    .set(await cw())
    .expect(422);
  await approve('casework.removal-exit');
  // Increment 189 (ADP-29): legally free and the pre-adoptive placement hold; the adoptive placement
  // agreement is not signed yet (the subsidy agreement above is a draft).
  const before = await adoption();
  const unmet = before.checks.breakLink.filter((c: { met: boolean }) => !c.met).map((c) => c.key);
  expect(unmet).toEqual(['agreement-signed']);
  expect((before as unknown as { breakLinkDetails: Record<string, unknown> }).breakLinkDetails).toMatchObject(
    {
      tprParent1On: expect.any(String),
      placement: { setting: 'pre-adoptive-home', removalStartOn: expect.any(String) },
      agreementSignedOn: null,
    },
  );
  // Increment 272 (ADP4-23): once sent, the agreement gives the date: parent 1's signature date.
  await sql(
    `UPDATE finance.subsidy_agreement SET status = 'review', signer1_signed_on = $2, signer2_signed_on = $3 WHERE id = $1`,
    [agreement, dateAgo(3), dateAgo(2)],
  );
  const sent = await adoption();
  expect(sent.checks.breakLink.every((c: { met: boolean }) => c.met)).toBe(true);
  expect((sent as unknown as { breakLinkDetails: Record<string, unknown> }).breakLinkDetails).toMatchObject({
    agreementSignedOn: dateAgo(3),
  });
  await sql(`UPDATE finance.subsidy_agreement SET status = 'incomplete' WHERE id = $1`, [agreement]);
  await api()
    .post(link(a.id) + '/submit')
    .set(await cw())
    .expect(422);
  await api()
    .put(link(a.id))
    .set(await cw())
    .set('If-Match', String(before.version))
    .send({
      courtOrderOn: dateAgo(1),
      agreementSignedOn: dateAgo(2),
    })
    .expect(200);
  expect((await adoption()).checks.breakLink.every((c: { met: boolean }) => c.met)).toBe(true);
  await api()
    .post(link(a.id) + '/submit')
    .set(await cw())
    .expect(201);
  // Increment 283 (D10): the supervisor reads the same facts as the worker, and may decide on the page.
  const blv = async (h: Headers) =>
    (
      await api()
        .get('/api/v1/casework/adoptions/' + a.id + '/break-link')
        .set(h)
        .expect(200)
    ).body;
  const [worker, theirs] = [await blv(await cw()), await blv(await as('director'))];
  for (const k of ['legallyFree', 'placement', 'agreement', 'finalization', 'courtOrderOn', 'records'])
    expect(theirs[k]).toEqual(worker[k]);
  expect(worker).toMatchObject({ status: 'submitted', editable: false, decision: null });
  expect(theirs.decision).toMatchObject({ id: expect.any(String) });
  await approve('casework.break-the-link');
  // Increment 283 (decisions Q2 and Q3): the approval ends the plan and blocks new ones; the worker
  // then creates the adoption case, choosing its case worker.
  await createAdoptionCase({ api, cw, s, sql, workerId, adoptionId: a.id });

  // The foster care case and the birth identity are gone for the worker (Q29-2).
  await api()
    .get('/api/v1/casework/cases/' + s['case'])
    .set(await cw())
    .expect(403);
  await api()
    .get('/api/v1/persons/' + s['child'] + '/profile')
    .set(await cw())
    .expect(404);
  const matches = (
    await api()
      .get('/api/v1/persons/search')
      .query({ givenName: 'Rowan', familyName: 'Removalfield' })
      .set(await cw())
      .expect(200)
  ).body;
  expect(matches.map((m: { id: string }) => m.id)).not.toContain(s['child']);
  // The birth parent stays searchable; the link to the sealed child is hidden (Q29-4).
  const parent = (
    await api()
      .get('/api/v1/persons/' + s['parent'] + '/profile')
      .set(await cw())
      .expect(200)
  ).body;
  expect(parent.relationships.map((r: { otherPersonId: string }) => r.otherPersonId)).not.toContain(
    s['child'],
  );

  // The confidential adoption case: the new identity, no relationships, the agreement followed.
  const mine = (
    await api()
      .get('/api/v1/casework/cases')
      .set(await cw())
      .expect(200)
  ).body;
  expect(mine.map((c: { id: string }) => c.id)).not.toContain(s['case']);
  const adoptionCase = mine.find((c: { programArea: string }) => c.programArea === 'adoption');
  expect(adoptionCase).toBeTruthy();
  const view = (
    await api()
      .get('/api/v1/casework/cases/' + adoptionCase.id)
      .set(await cw())
      .expect(200)
  ).body;
  expect(view).toMatchObject({ caseLabel: 'Adoption case', sealed: false });
  const child = view.members.find((m: { roles: string[] }) => m.roles.includes('child'));
  expect(child.person).toMatchObject({ givenName: 'Rowan', familyName: 'Cedarfield' });
  expect(child.personId).not.toBe(s['child']);
  const profile = (
    await api()
      .get('/api/v1/persons/' + child.personId + '/profile')
      .set(await cw())
      .expect(200)
  ).body;
  expect(profile).toMatchObject({ birthDate: '2019-03-03', relationships: [], sealed: false });
  // Increment 189 (ADP-41): the adoption case tracks the worker's monthly visit with the child.
  const visits = (
    await api()
      .get('/api/v1/casework/cases/' + adoptionCase.id + '/contacts')
      .set(await cw())
      .expect(200)
  ).body.visits as { personId: string; visitedThisMonth: boolean }[];
  expect(visits).toEqual([expect.objectContaining({ personId: child.personId, visitedThisMonth: false })]);
  // Increment 284: the adoption case tabs, the case list columns, the profile flags and the notices.
  await adoptionCasePanels({
    api,
    cw,
    sql,
    dateAgo,
    caseId: adoptionCase.id,
    childPersonId: child.personId,
    agreementId: agreement,
  });
  // Increment 272: the subsidy agreement followed, remembering the case it came from.
  const moved = await sql(
    'SELECT id, case_id, child_person_id, origin_case_id FROM finance.subsidy_agreement WHERE program = $1',
    ['adoption'],
  );
  expect(moved).toEqual([
    { id: agreement, case_id: adoptionCase.id, child_person_id: child.personId, origin_case_id: s['case'] },
  ]);
  const audit = await sql(
    `SELECT entity_id FROM audit.audit_event WHERE action = 'finance.agreement-moved-to-adoption-case'`,
    [],
  );
  expect(audit).toEqual([{ entity_id: adoptionCase.id }]);

  // With the permission, the sealed record is readable and names the adoption case.
  const sealed = (
    await api()
      .get('/api/v1/casework/cases/' + s['case'])
      .set(await as('sealedReader'))
      .expect(200)
  ).body;
  expect(sealed.sealed).toBe(true);
  const sealedAdoptions = (
    await api()
      .get('/api/v1/casework/cases/' + s['case'] + '/adoptions')
      .set(await as('sealedReader'))
      .expect(200)
  ).body;
  expect(sealedAdoptions[0]).toMatchObject({ breakStatus: 'approved', adoptionCaseId: adoptionCase.id });
  await api()
    .get('/api/v1/persons/' + s['child'] + '/profile')
    .set(await as('sealedReader'))
    .expect(200);
}
