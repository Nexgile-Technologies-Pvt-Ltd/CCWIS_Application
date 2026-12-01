import { ADOPTION_DISCLOSURE_V3, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { disclosureOnlyPlanning } from './adoption-settings-281.js';
import { breakTheLink } from './break-link-flow.js';
import { approvedPlacement, exitPlacement } from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 21 exit criterion (model2.json `rfs-adoption` stages 1–15, FD 07): with adoption as a
 * permanency goal, the worker records the search, matching review and home study, selects the
 * family, places the child in their pre-adoptive home, has the disclosure approved, and finalises
 * once the child is legally free, the supervision period and visits are met and the decree is in
 * Court. Synthetic data; the placement is back-dated so the six-month period has passed.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const dateAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - days * day));

describe.skipIf(!url)('Adoption up to finalisation', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (kind: string, decision: 'approve' | 'return' = 'approve') => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic review note' })
      .expect(201);
  };
  const cw = async () => as('caseworker');
  const adoption = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/adoptions`)
        .set(await cw())
        .expect(200)
    ).body[0];
  const step = async (action: string, status: number, body: object = {}) =>
    api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/transitions/${action}`)
      .set(await cw())
      .send(body)
      .expect(status);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
        // Q29-2: an agency role given the sealed-records permission.
        sealed: [...ROLE_GRANTS['director']!, ['casework.sealed.read', 'use']],
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
        sealedReader: ['sealed'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-9', 'SYN Adoptive Home Cedar', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await cw())
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await cw())
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('investigation.case-request');
    s['case'] = (
      await api()
        .get(inv)
        .set(await cw())
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          removedAt: ago(200),
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await approve('casework.removal');
    // Increment 265: a permanency plan needs an approved placement (a foster home before the adoptive one).
    s['foster'] = await approvedPlacement(t, api, as, s['removal']!, ago(199), 'director');
    s['provider'] = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body.find((p: { name: string }) => p.name === 'SYN Adoptive Home Cedar').id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('starts only with adoption as a permanency goal; the matching review timer starts', async () => {
    const start = async (status: number) =>
      api()
        .post(`/api/v1/casework/cases/${s['case']}/adoptions`)
        .set(await cw())
        .send({ childPersonId: s['child'] })
        .expect(status);
    await start(422);
    const plan = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          primaryGoal: 'reunification',
          concurrentGoal: 'adoption',
          goalSetOn: dateAgo(30),
          parent1PersonId: s['parent'],
        })
        .expect(201)
    ).body.id;
    s['plan'] = plan;
    // Increment 235 (B10): the ten plan questions are answered before the plan is sent.
    await answerPlanQuestions(api, await cw(), s['case']!, plan);
    await api()
      .post(`/api/v1/casework/permanency/${plan}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await approve('casework.permanency-plan');
    s['adoption'] = (await start(201)).body.id;
    await start(422);
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body;
    expect(view.timers.map((x: { label: string }) => x.label)).toContain(
      `Adoption matching review · ${view.caseNumber}`,
    );
  });

  it('selecting the family needs the search, matching review and home study', async () => {
    await step('match', 422);
    const matching = {
      diligentSearchOn: dateAgo(60),
      matchingReviewOn: dateAgo(55),
      recruitment: ['relative-search', 'state-exchange'],
      adoptiveProviderId: s['provider'],
      homeStudyApprovedOn: dateAgo(50),
      selectedOn: dateAgo(45),
    };
    const put = async (status: number, version: number) =>
      api()
        .put(`/api/v1/casework/adoptions/${s['adoption']}/matching`)
        .set(await cw())
        .set('If-Match', String(version))
        .send(matching)
        .expect(status);
    const saved = (await put(200, (await adoption()).version)).body;
    // Increment 132/142 (F4): If-Match is the adoption's version; a stale one is refused with 409.
    expect((await adoption()).version).toBe(saved.version);
    expect((await put(409, saved.version - 1)).body.code).toBe('VERSION_CONFLICT');
    expect((await put(200, saved.version)).body.version).toBe(saved.version + 1);
    const a = await adoption();
    expect(a.checks.match.every((c: { met: boolean }) => c.met)).toBe(true);
    await step('match', 201);
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body;
    expect(view.timers.map((x: { label: string }) => x.label)).not.toContain(
      `Adoption matching review · ${view.caseNumber}`,
    );
  });

  it('the pre-adoptive placement must be in the selected family’s home', async () => {
    await step('place', 422);
    await exitPlacement(api, as, s['foster']!, {
      exitAt: ago(191),
      exitType: 'change-of-placement',
      exitReason: 'child-needs',
    });
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await cw())
      .send({
        providerId: s['provider'],
        setting: 'pre-adoptive-home',
        startAt: ago(190),
        justification: 'SYN: the selected adoptive family.',
      })
      .expect(201);
    await approve('casework.placement');
    // Increment 53 (FR8.94): the family lives in another state, so the receiving state's ICPC
    // approval of the adoptive placement must be verified first.
    const selected = await adoption();
    await api()
      .put(`/api/v1/casework/adoptions/${s['adoption']}/family`)
      .set(await cw())
      .set('If-Match', String(selected.version))
      .send({ jurisdiction: 'inter' })
      .expect(200);
    await step('place', 422);
    const icpc = (await adoption()).checks.place.find((c: { key: string }) => c.key === 'icpc-approved');
    expect(icpc).toMatchObject({ met: false });
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO icpc.icpc_request (id, agency_id, case_id, child_person_id, batch_id, request_number, receiving_state,
         placement_type, status, workflow_version, decision_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, gen_random_uuid(), 'ICPC-26-00901', 'WI', 'adoptive', 'approved', 1, $4, $5, $5)`,
      [t.agencyId, s['case'], s['child'], dateAgo(1), t.users['caseworker']!.id],
    );
    expect(
      (await adoption()).checks.place.find((c: { key: string }) => c.key === 'icpc-approved'),
    ).toMatchObject({
      met: true,
      detail: expect.stringContaining('ICPC-26-00901 approved by WI'),
    });
    await step('place', 201);
    expect((await adoption()).status).toBe('placed');
  });

  it('finalisation needs the child legally free, the disclosure, the supervision period, visits and the decree', async () => {
    await step('finalise', 422);
    let a = await adoption();
    expect(a.checks.finalise.map((c: { key: string; met: boolean }) => [c.key, c.met])).toEqual([
      ['legally-free', false],
      ['disclosure-approved', false],
      ['supervision-period', true],
      ['post-placement-visits', false],
      ['decree-recorded', false],
    ]);
    // Increment 281: this agency needs only the disclosure to submit the planning (settings).
    await disclosureOnlyPlanning(api, as, ['adminOne', 'adminTwo']);
    await api()
      .put(`/api/v1/casework/adoptions/${s['adoption']}/disclosure`)
      .set(await cw())
      .set('If-Match', String(a.version))
      .send({
        // Increment 178: the CJAMS 20-item disclosure checklist (form v3 since increment 281).
        answers: {
          ...Object.fromEntries(
            ADOPTION_DISCLOSURE_V3.sections
              .flatMap((x) => x.fields)
              .filter((x) => x.type === 'radio')
              .map((x) => [x.key, 'yes']),
          ),
          disclosedOn: dateAgo(20),
          disclosedTo: 'SYN Adoptive parents',
          completedBy: 'SYN Case Worker',
        },
      })
      .expect(200);
    await api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/disclosure/submit`)
      .set(await cw())
      .expect(201);
    await approve('casework.adoption-disclosure');
    for (const days of [150, 100, 40])
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/contacts`)
        .set(await cw())
        .send({
          type: 'home-visit',
          purpose: 'post-placement-visit',
          participantPersonIds: [s['child']],
          inResidence: true,
          ...noteFields(ago(days), [s['child']!]),
          narrative: 'SYN: the child is settled with the family.',
        })
        .expect(201);
    await api()
      .post(`/api/v1/court/cases/${s['case']}/parental-rights`)
      .set(await cw())
      .send({
        childPersonId: s['child'],
        parentPersonId: s['parent'],
        status: 'terminated',
        effectiveOn: dateAgo(30),
      })
      .expect(201);
    const petition = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          type: 'adoption',
          filedOn: dateAgo(10),
          court: 'SYN Juvenile Court',
        })
        .expect(201)
    ).body.id;
    const hearing = (
      await api()
        .post(`/api/v1/court/petitions/${petition}/hearings`)
        .set(await cw())
        .send({ type: 'adoption', scheduledAt: ago(1), judge: 'SYN Judge' })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/court/hearings/${hearing}/outcome`)
      .set(await cw())
      .send({ status: 'held', heldAt: ago(1) })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${hearing}/order`)
      .set(await cw())
      .send({ orderedOn: dateAgo(1), type: 'adoption-decree', bestInterest: true })
      .expect(201);
    a = await adoption();
    expect(a.checks.finalise.every((c: { met: boolean }) => c.met)).toBe(true);
    // Increment 24 (Q21-4): this agency has finalisation send the exit from care for approval.
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'casework.adoption-requirements',
      payload: {
        key: 'casework.adoption-requirements',
        version: 4,
        hitPolicy: 'UNIQUE',
        inputs: ['requirement'],
        outputs: ['value'],
        rules: [
          { id: 'supervision', when: [{ eq: 'supervision-days' }], then: { value: 180 } },
          { id: 'visits', when: [{ eq: 'post-placement-visits' }], then: { value: 3 } },
          { id: 'ends-removal', when: [{ eq: 'finalisation-ends-removal' }], then: { value: 1 } },
        ],
      },
    });
    await step('finalise', 201);
    const approvals = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('director'))
        .expect(200)
    ).body;
    expect(approvals.map((x: { kind: string }) => x.kind)).toContain('casework.removal-exit');
    a = await adoption();
    expect(a).toMatchObject({ status: 'finalised', finalisedOn: dateAgo(1), disclosureStatus: 'approved' });
    const history = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await cw())
        .expect(200)
    ).body.history.map((h: { action: string }) => h.action);
    expect(history).toEqual(
      expect.arrayContaining([
        'casework.adoption-started',
        'casework.adoption-matched',
        'casework.adoption-placed',
        'casework.adoption-disclosure-approved',
        'casework.adoption-finalised',
      ]),
    );
  });
  it('break the link: the birth identity and the foster care case are sealed; a confidential adoption case opens', async () => {
    const sql = (text: string, params: unknown[]) =>
      tenantQuery<Record<string, unknown>>(t.pool, t.agencyId, text, params);
    s['worker'] = t.users['caseworker']!.id; // increment 283: the case worker chosen in Route case
    await breakTheLink({ api, as, cw, approve, adoption, s, dateAgo, sql });
    // Increment 171 (FD 12): the generated adoption case opens the IV-E adoption episode.
    const ive = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT bio_child_person_id, kind, status FROM eligibility.assistance_determination WHERE program = 'adoption'`,
      [],
    );
    expect(ive).toEqual([{ bio_child_person_id: s['child'], kind: 'initial', status: 'to-be-assigned' }]);
  });
});
