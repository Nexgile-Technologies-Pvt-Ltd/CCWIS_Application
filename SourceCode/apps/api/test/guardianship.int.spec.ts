import { GAP_DISCLOSURE_YES, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { approvedAgreement, expectAgreementGate } from './gap-agreement-274.js';
import { applicationAnswers, signApplication } from './guardianship-application-269.js';
import {
  expectClosingBeforeCourt,
  expectDisclosureDerived,
  expectGranted,
  fieldsOf,
} from './guardianship-checklists-270.js';
import { expectInboxRow, expectNewSteps, stepMap } from './guardianship-steps-268.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 43 exit criterion (reference GAP flow, FD 06): a child placed with a relative for more
 * than six months, with guardianship as the approved permanency goal, is granted guardianship once
 * the application, suitability report, disclosure checklist and the court's order are recorded and
 * the child is under 18 at the order. Synthetic data; the placement is back-dated.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const dateAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - days * day));

describe.skipIf(!url)('Guardianship by a relative', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (kind: string) => {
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
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  const cw = async () => as('caseworker');
  const guardianship = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/guardianships`)
        .set(await cw())
        .expect(200)
    ).body[0];
  /** Increment 268: the planning page's steps and rail. */
  const steps = async (id: string) =>
    (
      await api()
        .get(`/api/v1/casework/guardianships/${id}/steps`)
        .set(await cw())
        .expect(200)
    ).body;
  /** Increment 270 (Q6): SAVE on the closing checklist; the fields it refuses. */
  const closing = async (id: string, homeStudyConfirmed: boolean, status: number) =>
    fieldsOf(
      (
        await api()
          .post(`/api/v1/casework/guardianships/${id}/closing`)
          .set(await cw())
          .send({ homeStudyConfirmed })
          .expect(status)
      ).body,
    );
  const met = (g: { checks: { key: string; met: boolean }[] }) =>
    Object.fromEntries(g.checks.map((c) => [c.key, c.met]));

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-43', 'SYN Kin Home Willow', 'kin-home', 'licensed', 2, $2, $2)`,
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
          removedAt: ago(230),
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
    s['provider'] = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body.find((p: { name: string }) => p.name === 'SYN Kin Home Willow').id;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await cw())
      .send({
        providerId: s['provider'],
        setting: 'foster-family-relative',
        startAt: ago(220),
        justification: 'SYN: the relative home keeps the child with family.',
      })
      .expect(201);
    await approve('casework.placement');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('records the guardianship and checks the GAP prerequisites', async () => {
    // Increment 265 (GAP1-45): guardianship planning follows an approved guardianship plan.
    const early = await api()
      .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
      .set(await cw())
      .send({ childPersonId: s['child'] })
      .expect(422);
    expect(early.body.message).toBe(
      'The child needs an approved permanency plan with guardianship as a goal.',
    );
    // The permanency goal: guardianship, approved by the supervisor.
    const plan = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          primaryGoal: 'guardianship',
          // Increment 265: APPLA is for youth 14 and over (OOH-34); this child is younger.
          concurrentGoal: 'relative',
          goalSetOn: dateAgo(60),
          justification: 'SYN: reunification and adoption were ruled out by the court.',
          parent1PersonId: s['parent'],
        })
        .expect(201)
    ).body.id;
    // Increment 235 (B10): the ten plan questions are answered before the plan is sent.
    await answerPlanQuestions(api, await cw(), s['case']!, plan);
    await api()
      .post(`/api/v1/casework/permanency/${plan}/transitions/submit`)
      .set(await cw())
      .expect(201);
    await approve('casework.permanency-plan');
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
      .set(await cw())
      .send({ childPersonId: s['child'] })
      .expect(201);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
      .set(await cw())
      .send({ childPersonId: s['child'] })
      .expect(422);
    let g = await guardianship();
    expect(met(g)).toMatchObject({
      // Increment 270: the guardian is the placement's provider until the worker chooses a home.
      'placed-with-relative': true,
      'guardianship-goal': true,
      application: false,
      'court-order': false,
    });
    await api()
      .put(`/api/v1/casework/guardianships/${g.id}`)
      .set(await cw())
      .set('If-Match', String(g.version))
      .send({ applicationOn: '2099-01-01' })
      .expect(422);
    const details = {
      guardianProviderId: s['provider'],
      applicationOn: dateAgo(30),
      homeStudyOn: dateAgo(20),
      disclosureOn: dateAgo(10),
      maritalStatus: 'single',
      relationship: ['relative', 'foster-parent'],
      jurisdiction: 'intra',
    };
    const put = async (status: number, version: number) =>
      api()
        .put(`/api/v1/casework/guardianships/${g.id}`)
        .set(await cw())
        .set('If-Match', String(version))
        .send(details)
        .expect(status);
    await put(200, g.version as number);
    // Increment 132/142 (F4): If-Match is the guardianship's version; a stale one is refused with 409.
    const v = (await guardianship()).version as number;
    expect((await put(409, v - 1)).body.code).toBe('VERSION_CONFLICT');
    expect((await put(200, v)).body.version).toBe(v + 1);
    // Increment 178 (S-GAP r76-87): the application and the disclosure checklist, each approved.
    g = await guardianship();
    expect(met(g)).toMatchObject({ application: false, disclosure: false });
    const doc = async (which: string, answers: object, status = 200) => {
      const current = await guardianship();
      return api()
        .put(`/api/v1/casework/guardianships/${current.id}/${which}`)
        .set(await cw())
        .set('If-Match', String(current.version))
        .send({ answers })
        .expect(status);
    };
    const submit = async (which: string, status = 201) =>
      api()
        .post(`/api/v1/casework/guardianships/${g.id}/${which}/submit`)
        .set(await cw())
        .expect(status);
    // Increment 269: the application form v3 (relationships, acknowledgements, applicant, dates).
    const application = applicationAnswers(dateAgo);
    // Increment 268 (GAP1-18, GAP2-7): seven steps; each waits for the one before it.
    let view = await steps(g.id);
    expectNewSteps(view);
    expect((await doc('disclosure', { disclosureOn: dateAgo(12) }, 422)).body.message).toBe(
      'Complete the agreement first.',
    );
    const closingFirst = await api()
      .post(`/api/v1/casework/guardianships/${g.id}/closing`)
      .set(await cw())
      .expect(422);
    expect(closingFirst.body.message).toBe('Complete the disclosure checklist first.');
    // Increment 189 (GAP-6): the successor guardian's provider ID must exist.
    const unknown = await doc('application', { ...application, successorProviderId: 'SYN-PRV-NONE' }, 422);
    expect(unknown.body.details[0]).toMatchObject({ field: 'successorProviderId', code: 'UNKNOWN_PROVIDER' });
    // Increment 269 (GAP1-20): every acknowledgement is required; the signatures before sending.
    expect((await doc('application', { ...application, relative: false }, 422)).body.details[0].field).toBe(
      'relative',
    );
    await doc('application', { ...application, successorProviderId: 'syn-prv-43' });
    expect((await submit('application', 422)).body.details.map((d: { field: string }) => d.field)).toEqual([
      'primarySignature',
      'directorSignature',
    ]);
    for (const signer of ['primary', 'director'] as const)
      await signApplication(api, await cw(), g.id, signer, 'SYN Signer').expect(200);
    await submit('application');
    // Increment 268 (GAP1-26, GAP1-27): the inbox row's group, words and link to the step.
    expectInboxRow(
      (
        await api()
          .get('/api/v1/work/approvals')
          .set(await as('director'))
          .expect(200)
      ).body,
      s['case']!,
      g.id,
    );
    view = await steps(g.id);
    expect(stepMap(view).application).toEqual(['review', null]);
    expect(view.rail.pending).toMatchObject([
      { step: 'application', label: 'Guardianship application review' },
    ]);
    await approve('casework.gap-application');
    // Increment 274 (GAP2-7): the guardianship agreement comes before the disclosure checklist.
    expectAgreementGate(await steps(g.id), 'before');
    await approvedAgreement(api, cw, approve, s['case']!, s['child']!, dateAgo(5));
    expectAgreementGate(await steps(g.id), 'after');
    const disclosure = {
      disclosureOn: dateAgo(12),
      planningMeetingOn: dateAgo(40),
      orientationOn: dateAgo(15),
      consultation14: 'na',
      attachedPrimary: 'yes',
      attachedSecondary: 'na',
      ...Object.fromEntries(GAP_DISCLOSURE_YES.map((k) => [k, 'yes'])),
    };
    await doc('disclosure', { ...disclosure, safeHome: 'no' });
    expect((await submit('disclosure', 422)).body.details[0].field).toBe('safeHome');
    // Increment 270 (GAP2-8): items 1-5 are the records' answers, whatever the worker sends.
    await doc('disclosure', { ...disclosure, committedSixMonths: 'no' });
    await submit('disclosure');
    // The step page's decision box: the request waiting for the supervisor, with its version.
    expect((await guardianship()).disclosureInfo.pending).toMatchObject({ version: expect.any(Number) });
    await approve('casework.gap-disclosure');
    view = await steps(g.id);
    expect(stepMap(view)).toMatchObject({ disclosure: ['approved', null], closing: ['not-started', null] });
    expect(view.rail.activity.map((x: { event: string }) => x.event)).toEqual(
      expect.arrayContaining(['Disclosure checklist approved', 'Agreement approved']),
    );
    g = await guardianship();
    expect(g.steps).toHaveLength(7);
    // Increment 189 (GAP-14): provider ID, entered by and the history grid around the checklist.
    expect(g.disclosureInfo).toMatchObject({ providerId: 'SYN-PRV-43', enteredBy: expect.any(String) });
    expect(g.disclosureInfo.pending).toBeNull();
    expect(g.disclosureInfo.history.map((h: { event: string }) => h.event)).toEqual(
      expect.arrayContaining(['Saved', 'Sent for approval', 'Approved']),
    );
    expect(g.documents).toMatchObject({
      application: { status: 'approved' },
      disclosure: { status: 'approved' },
    });
    expectDisclosureDerived(g, dateAgo(0), dateAgo(40));
    expect(met(g)).toMatchObject({
      'placed-with-relative': true,
      'guardianship-goal': true,
      application: true,
      suitability: true,
      disclosure: true,
      'court-order': false,
      'under-age': false,
    });
    // Increment 270 (Q6, GAP2-19): no Finalise action; the closing checklist waits for the court
    // and the end of the removal (items 2-3), and the worker's home study tick (item 1).
    expectClosingBeforeCourt(g);
    expect(await closing(g.id, true, 422)).toEqual(['court-award', 'removals-ended']);
  });

  it('grants the guardianship when the closing checklist is saved (Q6)', async () => {
    const petition = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await cw())
        .send({
          childPersonId: s['child'],
          type: 'guardianship',
          filedOn: dateAgo(9),
          court: 'SYN Circuit Court',
        })
        .expect(201)
    ).body.id;
    const hearing = (
      await api()
        .post(`/api/v1/court/petitions/${petition}/hearings`)
        .set(await cw())
        .send({ type: 'guardianship-review', scheduledAt: ago(2), judge: 'SYN Judge' })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/court/hearings/${hearing}/outcome`)
      .set(await cw())
      .send({ status: 'held', heldAt: ago(2) })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${hearing}/order`)
      .set(await cw())
      .send({ orderedOn: dateAgo(2), type: 'guardianship-granted', bestInterest: true })
      .expect(201);
    let g = await guardianship();
    expect(met(g)).toMatchObject({ 'court-order': true, 'under-age': true, suitability: true });
    expect(await closing(g.id, true, 422)).toEqual(['removals-ended']);
    // GAP3-9 narration: the worker ends the placement (exit from care) before the closing checklist.
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/request-exit`)
      .set(await cw())
      .send({ exitAt: new Date().toISOString(), exitReason: 'guardianship', note: 'SYN: guardianship.' })
      .expect(201);
    await approve('casework.removal-exit');
    // Item 1 is the worker's tick; the Finalise action is gone (Q6).
    expect(await closing(g.id, false, 422)).toEqual(['homeStudyConfirmed']);
    const finalise = await api()
      .post(`/api/v1/casework/guardianships/${g.id}/transitions/finalise`)
      .set(await cw());
    expect(finalise.status).toBeGreaterThanOrEqual(400);
    expect(
      (await steps(g.id)).steps.find((x: { key: string }) => x.key === 'subsidy-rate').lockedReason,
    ).toBe('Save the closing checklist first.');
    await closing(g.id, true, 201);
    g = await guardianship();
    expectGranted(g, await steps(g.id), dateAgo(2), dateAgo(0));
    await closing(g.id, true, 422);

    // Increment 44 (FD 06): the order starts the yearly guardianship review hearing.
    const view = (
      await api()
        .get('/api/v1/casework/cases/' + s['case'])
        .set(await cw())
        .expect(200)
    ).body;
    expect(JSON.stringify(view)).toContain('Guardianship review hearing due');
    expect(view.removals[0].status).toBe('ended');
  });
});
