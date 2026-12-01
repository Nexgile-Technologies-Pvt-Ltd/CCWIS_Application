import { expect } from 'vitest';
import { staleThenCurrent } from './if-match-steps.js';
import { tenantQuery } from './support.js';
import { ok, type RfsSteps } from './rfs-steps-base.js';
import { cjamsAssessmentDraftAndReturn, cjamsRelationshipsAndDecisions } from './rfs-assessment-steps.js';
import { inHomeTemplateCatalogue } from './assessment-template-steps.js';

export { ok, type RfsSteps } from './rfs-steps-base.js';

/**
 * Increment 93 (CJAMS) steps of the service case's stage 7: the service agreement approved by a
 * supervisor, then the closure checklist (everyone confirmed, every service log complete). Synthetic data.
 */
export async function cjamsAgreementAndClosureChecks({
  t,
  s,
  caseUrl,
  api,
  as,
  approve,
  caseView,
}: RfsSteps) {
  // Increment 93 (CJAMS): the service agreement, approved by a supervisor.
  await api()
    .post(`${caseUrl}/agreement/submit`)
    .set(await as('caseworker'))
    .send({})
    .expect(ok(422));
  // The agreement is an upsert: If-Match 0 while none is saved.
  const none = ((await caseView('caseworker')).agreement?.version as number | undefined) ?? 0;
  await api()
    .put(`${caseUrl}/agreement`)
    .set(await as('caseworker'))
    .set('If-Match', String(none))
    .send({
      agreementOn: '2026-10-20',
      signatureObtained: true,
      familyMemberIds: [s['parent']],
      reason: 'SYN: the school asked for help after an exclusion.',
    })
    .expect(ok(422));
  await api()
    .put(`${caseUrl}/agreement`)
    .set(await as('caseworker'))
    .set('If-Match', String(none))
    .send({
      agreementOn: '2026-10-20',
      signatureObtained: true,
      signedOn: '2026-10-20',
      familyMemberIds: [s['parent']],
      reason: 'SYN: the school asked for help after an exclusion.',
    })
    .expect(ok(200));
  // Increment 132 (F4 phase 1): If-Match names the draft agreement's version.
  const agreement = (await caseView('caseworker')).agreement;
  await staleThenCurrent(
    api,
    await as('caseworker'),
    `${caseUrl}/agreement`,
    {
      agreementOn: '2026-10-20',
      signatureObtained: true,
      signedOn: '2026-10-20',
      familyMemberIds: [s['parent']],
      reason: 'SYN: the school asked for help after an exclusion.',
    },
    agreement.version,
  );
  await api()
    .post(`${caseUrl}/agreement/submit`)
    .set(await as('caseworker'))
    .send({})
    .expect(ok(201));
  // The pending item showed in the Case tab with its CJAMS event description; the decision is in the history.
  const pending = await api()
    .get('/api/v1/work/approvals')
    .set(await as('supervisor'))
    .expect(200);
  expect(pending.body.find((r: { kind: string }) => r.kind === 'casework.service-agreement')).toMatchObject({
    group: 'case',
    event: 'Service agreement submitted',
    submittedByName: expect.any(String),
  });
  expect((await approve('casework.service-agreement')).status).toBe(201);
  const history = await api()
    .get('/api/v1/work/approvals/history')
    .set(await as('supervisor'))
    .expect(200);
  expect(history.body.find((r: { kind: string }) => r.kind === 'casework.service-agreement')).toMatchObject({
    status: 'approved',
    decidedByName: expect.any(String),
    note: 'Synthetic review note',
  });
  expect((await caseView('caseworker')).agreement).toMatchObject({
    status: 'approved',
    signedOn: '2026-10-20',
  });

  // CJAMS closure checklist: switched on for this agency; everyone confirmed, every service log complete.
  await tenantQuery(
    t.pool,
    t.agencyId,
    // Increment 190: by rule id (v4 puts the per-case-type rows first).
    `UPDATE config.configuration_version v
        SET payload = jsonb_set(v.payload, '{rules}', (
          SELECT jsonb_agg(CASE WHEN e.r->>'id' IN ('persons-confirmed', 'service-logs-complete')
                                THEN jsonb_set(e.r, '{then,value}', 'true') ELSE e.r END ORDER BY e.i)
            FROM jsonb_array_elements(v.payload->'rules') WITH ORDINALITY AS e(r, i)))
       FROM config.configuration_object o WHERE v.object_id = o.id AND o.key = 'casework.closure-settings'`,
  );
  await api()
    .post(`${caseUrl}/service-logs`)
    .set(await as('caseworker'))
    .send({
      service: 'SYN parenting group',
      plannedStart: '2026-10-20',
      personIds: [s['parent']],
      frequency: 'Weekly',
      duration: '1 hour',
      estimatedStart: '2026-10-20T15:00:00Z',
      estimatedEnd: '2026-10-28T15:00:00Z',
    })
    .expect(ok(201));
  let checks = (await caseView('caseworker')).closureChecks as { key: string; met: boolean }[];
  expect(
    checks
      .filter((c) => !c.met)
      .map((c) => c.key)
      .sort(),
  ).toEqual(['persons-confirmed', 'service-logs-complete']);
  await api()
    .post(`${caseUrl}/transitions/request-closure`)
    .set(await as('caseworker'))
    .send({})
    .expect(ok(422));
  const view0 = await caseView('caseworker');
  const log = view0.serviceLogs[0];
  await api()
    .put(`${caseUrl}/service-logs/${log.id}`)
    .set(await as('caseworker'))
    .set('If-Match', String(log.version))
    .send({ actualStart: '2026-10-21', actualEnd: '2026-10-20' })
    .expect(ok(422));
  await api()
    .put(`${caseUrl}/service-logs/${log.id}`)
    .set(await as('caseworker'))
    .set('If-Match', String(log.version))
    .send({ actualStart: '2026-10-21', actualEnd: '2026-12-15' })
    .expect(ok(200));
  const logVersion = (await caseView('caseworker')).serviceLogs[0].version;
  await staleThenCurrent(api, await as('caseworker'), `${caseUrl}/service-logs/${log.id}`, {}, logVersion);
  for (const m of view0.members as { personId: string }[])
    await api()
      .post(`${caseUrl}/members/${m.personId}/confirm`)
      .set(await as('caseworker'))
      .expect(ok(201));
  checks = (await caseView('caseworker')).closureChecks;
  expect(checks.every((c) => c.met)).toBe(true);
}

/** A 1x1 transparent PNG, standing in for a drawn signature. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * Increment 95 (CJAMS) steps after the plan is approved: signatures on the version (drawn, refused,
 * uploaded) and a visitation plan for the child. Synthetic data.
 */
export async function cjamsPlanSignaturesAndVisits(
  { t, s, caseUrl, api, as, approve, caseView }: RfsSteps,
  planId: string,
) {
  const sign = async (body: Record<string, unknown>, expected: number) =>
    api()
      .post(`/api/v1/casework/plans/${planId}/signatures`)
      .set(await as('caseworker'))
      .send(body)
      .expect(ok(expected));
  // A past date: the agency's today can be behind UTC.
  const today = '2026-10-15';
  await sign({ signerType: 'parent', name: 'SYN Parent', signedOn: today, method: 'drawn' }, 422);
  await sign({ signerType: 'nobody', name: 'SYN Parent', signedOn: today, method: 'refused' }, 422);
  await sign({ signerType: 'parent', name: 'SYN Parent', signedOn: '2999-01-01', method: 'refused' }, 422);
  await sign(
    {
      signerType: 'parent',
      personId: s['parent'],
      name: 'SYN Parent',
      signedOn: today,
      method: 'drawn',
      drawnImage: PNG,
    },
    201,
  );
  await sign(
    { signerType: 'child', personId: s['child'], name: 'SYN Child', signedOn: today, method: 'refused' },
    201,
  );
  await sign({ signerType: 'worker', name: 'SYN Worker', signedOn: today, method: 'uploaded' }, 422);
  await sign(
    {
      signerType: 'worker',
      name: 'SYN Worker',
      signedOn: today,
      method: 'uploaded',
      uploadedReference: 'SYN-DOC-1',
    },
    201,
  );
  const signatures = (await caseView('caseworker')).plan.signatures;
  expect(signatures.map((x: { method: string }) => x.method)).toEqual(['drawn', 'refused', 'uploaded']);
  expect(signatures[0]).toMatchObject({ drawn: true });
  expect(signatures[0]).not.toHaveProperty('drawnImage');

  // Visitation plan: a child on the case, a known frequency, a sensible period.
  const visit = async (body: Record<string, unknown>, expected: number) =>
    api()
      .post(`${caseUrl}/visitation-plans`)
      .set(await as('caseworker'))
      .send(body)
      .expect(ok(expected));
  const base = {
    childPersonId: s['child'],
    visitor: 'SYN Parent',
    frequency: 'weekly',
    establishedOn: today,
  };
  await visit({ ...base, childPersonId: s['parent'] }, 422);
  await visit({ ...base, frequency: 'hourly' }, 422);
  await visit({ ...base, endOn: '2000-01-01' }, 422);
  const created = await visit({ ...base, supervised: true, location: 'SYN family centre' }, 201);
  const plan = (await caseView('caseworker')).visitationPlans.find(
    (v: { id: string }) => v.id === created.body.id,
  );
  await api()
    .put(`${caseUrl}/visitation-plans/${created.body.id}`)
    .set(await as('caseworker'))
    .set('If-Match', String(plan.version))
    .send({ ...base, frequency: 'biweekly', supervised: false })
    .expect(ok(200));
  expect((await caseView('caseworker')).visitationPlans).toEqual([
    expect.objectContaining({ frequency: 'biweekly', supervised: false, location: null }),
  ]);

  // Increment 96: a SAFE-C on the in-home case, for a child, approved by the supervisor.
  const NO_DANGERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));
  const SAFE_C = {
    ...NO_DANGERS,
    initiatedOn: '2026-10-16T09:00',
    completedOn: '2026-10-16T10:00',
  };
  const assess = async (body: Record<string, unknown>, expected: number) =>
    api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send(body)
      .expect(ok(expected));
  expect(
    (await caseView('caseworker')).assessments.templates.map((x: { template: string }) => x.template),
  ).toEqual(expect.arrayContaining(['safe-c', 'safe-c-ohp', 'mfira']));
  await assess({ template: 'cans-f', answers: SAFE_C }, 422);
  await inHomeTemplateCatalogue({ t, s, caseUrl, api, as, approve, caseView });
  await assess({ template: 'safe-c', answers: SAFE_C }, 422);
  await assess({ template: 'safe-c', childPersonId: s['parent'], answers: SAFE_C }, 422);
  await assess(
    { template: 'safe-c', childPersonId: s['child'], answers: { ...SAFE_C, initiatedOn: null } },
    422,
  );
  await cjamsAssessmentDraftAndReturn({ t, s, caseUrl, api, as, approve, caseView }, SAFE_C);
  await cjamsRelationshipsAndDecisions({ t, s, caseUrl, api, as, approve, caseView });
  const done = await assess({ template: 'safe-c', childPersonId: s['child'], answers: SAFE_C }, 201);
  // Increment 121 (CJAMS closure checklist item 2): a case cannot close while an assessment waits.
  expect((await caseView('caseworker')).closureChecks).toContainEqual(
    expect.objectContaining({ key: 'assessments-decided', met: false }),
  );
  expect(done.body.result).toBeTruthy();
  expect((await approve('casework.assessment')).status).toBe(201);
  expect((await caseView('caseworker')).assessments.items).toContainEqual(
    expect.objectContaining({
      template: 'safe-c',
      status: 'approved',
      result: done.body.result,
      childPersonId: s['child'],
    }),
  );

  // Increment 107: the out-of-home safety assessment before a trial home visit.
  // Increment 201 (A-3): the out-of-home version is offered only while the case has an out-of-home
  // program assignment; the child is placed for the trial visit, and the assignment ends after.
  const caseId = caseUrl.split('/').pop()!;
  const [placed] = await tenantQuery<{ id: string }>(
    t.pool,
    t.agencyId,
    `INSERT INTO person.program_assignment (id, agency_id, person_id, record_type, record_id, program_area,
       start_on, created_by, updated_by)
     VALUES (gen_random_uuid(), $1, $2, 'casework.service-case', $3, 'out-of-home', current_date - 1, $4, $4)
     RETURNING id`,
    [t.agencyId, s['child'], caseId, t.users['caseworker']!.id],
  );
  const ohp = await assess(
    {
      template: 'safe-c-ohp',
      childPersonId: s['child'],
      // Increment 211: the out-of-home safety assessment rebuilt from the reference video; an
      // influence answered No makes the child unsafe, with the unsafe context.
      answers: {
        ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i + 1}`, 'yes'])),
        s12: 'no',
        unsafeContext: 'whereabouts-unknown',
        initiatedOn: '2026-10-16T09:00',
        children: [{ child: s['child'], resource: 'SYN resource home', address: '1 SYN Street' }],
        placementContext: 'current',
        signatureObtained: 'yes',
        signatureObtainedOn: '2026-10-16',
        completedOn: '2026-10-16T10:00',
      },
    },
    201,
  );
  expect(ohp.body.result).toBe('unsafe');
  expect((await approve('casework.assessment')).status).toBe(201);
  await tenantQuery(
    t.pool,
    t.agencyId,
    `UPDATE person.program_assignment SET end_on = current_date WHERE id = $1`,
    [placed!.id],
  );

  // Increment 99: a sibling joins the case, then leaves; the last child cannot be taken off.
  const sibling = (
    await api()
      .post('/api/v1/persons')
      .set(await as('caseworker'))
      .send({ givenName: 'SYN', familyName: 'Siblingfield', birthDate: '2018-01-01' })
      .expect(ok(201))
  ).body.id as string;
  const member = async (body: object, expected: number) =>
    api()
      .post(`${caseUrl}/members`)
      .set(await as('caseworker'))
      .send(body)
      .expect(ok(expected));
  await member({ personId: sibling, roles: ['not-a-role'] }, 422);
  await member({ personId: sibling, roles: ['child'] }, 201);
  await member({ personId: sibling, roles: ['child'] }, 422);
  expect(
    (await caseView('caseworker')).members.find((m: { personId: string }) => m.personId === sibling),
  ).toMatchObject({ roles: ['child'] });
  const end = async (personId: string, reason: string, expected: number) =>
    api()
      .post(`${caseUrl}/members/${personId}/end`)
      .set(await as('caseworker'))
      .send({ reason })
      .expect(ok(expected));
  await end(sibling, 'SYN', 422);
  await end(sibling, 'SYN: moved to live with a grandparent.', 201);
  await end(s['child']!, 'SYN: the only child cannot leave the case.', 422);
  expect(
    (await caseView('caseworker')).members.some((m: { personId: string }) => m.personId === sibling),
  ).toBe(false);

  // Increment 104: a resource consult review on the service case.
  await api()
    .post(`${caseUrl}/records/consult-review`)
    .set(await as('caseworker'))
    .send({
      answers: {
        name: 'SYN consult',
        userType: 'resource-consultant',
        reviewDate: '2026-10-16',
        notes: 'SYN: parenting resources discussed.',
      },
    })
    .expect(ok(201));
  expect((await caseView('caseworker')).records).toEqual([
    expect.objectContaining({ kind: 'consult-review' }),
  ]);
}

/**
 * Increment 92 (CJAMS candidacy grid): candidacy is for a child of the case, and an evidence-based
 * practice that was not used needs a reason; then the determination is saved. `put` sends to the
 * plan and expects the status.
 */
export async function cjamsCandidacyRefusals(
  put: (path: string, body: object, expected: number) => Promise<unknown>,
  s: Record<string, string>,
): Promise<void> {
  const base = {
    track: 'prevention',
    candidate: true,
    determinedOn: '2026-10-20',
    familyFirstAttested: true,
  };
  await put(`candidacy/${s['parent']}`, { ...base, criteria: [], ebpReferral: false }, 422);
  await put(
    `candidacy/${s['child']}`,
    { ...base, criteria: ['informal-kinship'], ebpReferral: true, ebpUtilization: 'not-utilized' },
    422,
  );
  // Then the child's determination is saved.
  await put(
    `candidacy/${s['child']}`,
    {
      ...base,
      criteria: ['informal-kinship'],
      ebpReferral: true,
      ebpUtilization: 'not-utilized',
      ebpReason: 'waitlist',
    },
    200,
  );
}

/**
 * Increment 142 (F4 phase 2): the If-Match of a plan part. The header names the plan's version, an
 * item its own, a child's candidacy its determination's (0 before the first one is saved).
 */
export function planPartVersion(
  plan: {
    version: number;
    items: { id: string; version: number }[];
    candidacies: { childPersonId: string; version: number }[];
  },
  path: string,
): number {
  const [kind, id] = path.split('/');
  if (kind === 'items') return plan.items.find((i) => i.id === id)!.version;
  if (kind === 'candidacy') return plan.candidacies.find((c) => c.childPersonId === id)?.version ?? 0;
  return plan.version;
}
