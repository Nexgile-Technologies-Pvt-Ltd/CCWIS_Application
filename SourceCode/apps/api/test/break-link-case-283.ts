import type request from 'supertest';
import { expect } from 'vitest';

type Headers = Record<string, string>;

/**
 * Increment 283 (ADP4-23…ADP4-38; decisions Q2 and Q3; defects D9, D10, D11, D19, D20): after the
 * supervisor approved break the link, nothing is sealed yet; the child's permanency plan ended as goal
 * achieved and a new plan on the birth record is refused. The family worker reads the one Break the
 * link view (the record row, "Create the adoption case"), picks the case worker in Route case and
 * creates the adoption case: it starts on the finalisation date (the decree order date) and ends on
 * the 18th birthday; the new person has one role, "legally adopted" = Yes and no identifiers.
 */
export async function createAdoptionCase(ctx: {
  readonly api: () => ReturnType<typeof request>;
  readonly cw: () => Promise<Headers>;
  readonly s: Record<string, string>;
  readonly sql: (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;
  readonly workerId: string;
  readonly adoptionId: string;
}): Promise<void> {
  const { api, cw, s, sql, workerId, adoptionId } = ctx;
  const base = `/api/v1/casework/adoptions/${adoptionId}/break-link`;
  // Approved: the foster care case is still the worker's (no case, no sealing yet).
  const view = (
    await api()
      .get(base)
      .set(await cw())
      .expect(200)
  ).body;
  expect(view).toMatchObject({
    status: 'approved',
    statusLabel: 'Approved',
    editable: false,
    canCreateCase: true,
    adoptionCase: null,
    legallyFree: { met: true },
    placement: { met: true, setting: 'pre-adoptive-home', approvalStatus: 'Approved' },
    agreement: { met: true },
    finalization: { met: true, enabled: true },
  });
  expect(view.records).toEqual([
    expect.objectContaining({
      legallyFree: true,
      placement: true,
      agreement: true,
      finalized: true,
      caseCreatedOn: null,
      status: 'approved',
    }),
  ]);
  // D9: the finalisation date is the adoption decree's order date.
  const [decree] = await sql(
    `SELECT to_char(ordered_on, 'YYYY-MM-DD') AS on FROM court.court_order WHERE case_id = $1 AND type = 'adoption-decree' ORDER BY ordered_on DESC LIMIT 1`,
    [s['case']],
  );
  expect(view.finalization.finalizationOn).toBe(decree!['on']);
  // Q3: the plan ended as goal achieved; no new plan on the birth record (ADP4-32).
  const [plan] = await sql(`SELECT status, end_reason FROM casework.permanency_plan WHERE id = $1`, [
    s['plan'],
  ]);
  expect(plan).toEqual({ status: 'ended', end_reason: 'achieved' });
  const refused = await api()
    .post(`/api/v1/casework/cases/${s['case']}/permanency`)
    .set(await cw())
    .send({ childPersonId: s['child'], primaryGoal: 'adoption', goalSetOn: decree!['on'] })
    .expect(422);
  expect(refused.body.detail ?? refused.body.message ?? JSON.stringify(refused.body)).toContain(
    'birth record of an adopted child',
  );
  // ADP4-30: the Route case grid offers the worker themselves; the suggested name.
  const options = (
    await api()
      .get(base + '/route-options')
      .set(await cw())
      .expect(200)
  ).body;
  expect(options.workers.map((w: { id: string }) => w.id)).toContain(workerId);
  expect(options.newName.givenName).toBeTruthy();
  await api()
    .post(base + '/adoption-case')
    .set(await cw())
    .send({ workerId: '00000000-0000-4000-8000-000000000000' })
    .expect(422);
  const created = (
    await api()
      .post(base + '/adoption-case')
      .set(await cw())
      .send({ workerId, givenName: 'Rowan', familyName: 'Cedarfield' })
      .expect(201)
  ).body;
  expect(created.message).toBe(`Adoption case: ${created.caseNumber}`);
  await api()
    .post(base + '/adoption-case')
    .set(await cw())
    .send({ workerId })
    .expect((r) => expect([403, 404, 409, 422]).toContain(r.status));
  // ADP4-35: start = finalisation date, end = 18th birthday (child born 2019-03-03), dates only (D19).
  const [opened] = await sql(
    `SELECT to_char(service_start_on, 'YYYY-MM-DD') AS start, to_char(planned_end_on, 'YYYY-MM-DD') AS "end", family_worker_id, program_area FROM casework.service_case WHERE id = $1`,
    [created.adoptionCaseId],
  );
  expect(opened).toEqual({
    start: decree!['on'],
    end: '2037-03-03',
    family_worker_id: workerId,
    program_area: 'adoption',
  });
  // ADP4-36, ADP4-37 (D20): one role; legally adopted = Yes on the finalisation date; no SSN.
  const people = await sql(
    `SELECT m.roles, p.prior_adoption, to_char(p.prior_adoption_on, 'YYYY-MM-DD') AS prior_on,
            (SELECT count(*)::int FROM person.person_identifier i WHERE i.person_id = p.id) AS ids
       FROM casework.case_member m JOIN person.person p ON p.id = m.person_id WHERE m.case_id = $1`,
    [created.adoptionCaseId],
  );
  expect(people).toEqual([{ roles: ['child'], prior_adoption: 'yes', prior_on: decree!['on'], ids: 0 }]);
  // D11: the agreement moved with its data (type kept).
  const [agreement] = await sql(
    `SELECT agreement_type FROM finance.subsidy_agreement WHERE case_id = $1 AND program = 'adoption'`,
    [created.adoptionCaseId],
  );
  expect(agreement).toEqual({ agreement_type: 'state-adoption' });
}
