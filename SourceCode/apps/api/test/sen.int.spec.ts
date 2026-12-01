import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';
import { padsAnswers } from './screening-answers.js';

/**
 * Increment 174 (CJAMS SEN document; regression suite "Risk of Harm" TC_001, the SEN walk): a SEN is
 * a CPS intake with the newborn flagged in the person profile; the screening tool ticks "Substance
 * Exposed Newborn" (48 hours, risk of harm); screen-in opens the SEN service case (in-home tabs,
 * response timer, the case-open alert). The Plan of Safe Care starts only after the PADS assessment
 * is approved; it is the eight-section CJAMS form, Section I filled from the case, sent to a chosen
 * supervisor ("Review") and approved. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SAFETY = {
  'danger-to-self': { answer: 'no' },
  'mentally-impaired': { answer: 'no' },
  'danger-to-worker': { answer: 'no' },
  'mental-illness-signs': { answer: 'no' },
};
const NEWBORN_PROFILE = {
  sex: 'f',
  races: ['white'],
  ethnicity: 'unknown',
  workerSafety: SAFETY,
  priorAdoption: 'no',
  priorGuardianship: 'no',
  icwaInquiry: 'no',
  icwaUnderDefinition: 'no',
  substanceExposedNewborn: true,
  senSubstanceClass: 'syn-substance-class-a',
};
const NO = { providerInvolved: 'no', childFatality: 'no', traffickingConcern: 'no', workerRequest: 'agree' };
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe.skipIf(!url)('Substance-exposed newborn through CPS and the Plan of Safe Care', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const s: Record<string, string> = {};
  const report = async (who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${s['report']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const caseView = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const approve = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find(
      (a: { kind: string; link: string }) => a.kind === kind && a.link.includes(s['case']!),
    );
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(ok(201));
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the intake: a CPS report with a flagged newborn; the screening tool ticks SEN (48 hours)', async () => {
    s['report'] = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'face-to-face', purpose: 'cps' })
        .expect(201)
    ).body.id;
    const born = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    s['newborn'] = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({
          givenName: 'SYN Nova',
          familyName: 'Senfield',
          birthDate: born,
          addressLine: '1 SYN Sen Lane',
          city: 'Synville',
          profile: NEWBORN_PROFILE,
        })
        .expect(ok(201))
    ).body.id;
    s['parent'] = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName: 'SYN Remy', familyName: 'Senfield', birthDate: '1995-02-02' })
        .expect(ok(201))
    ).body.id;
    for (const [personId, roles] of [
      [s['newborn'], ['alleged-victim']],
      [s['parent'], ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${s['report']}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(ok(201));
    let draft = await report();
    const id = (pid: string) => draft.participants.find((p: { personId: string }) => p.personId === pid).id;
    await api()
      .patch(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({
        incidentLocation: 'SYN birthing centre',
        incidentDate: born,
        reporterName: 'SYN Nurse',
        reporterRole: 'medical',
        narrative: 'SYN: the hospital reports a positive toxicology screen at birth.',
        historyClearanceInfo: 'Not Available',
      })
      .expect(ok(200));
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/allegations`)
      .set(await as('intakeWorker'))
      .send({
        victimParticipantId: id(s['newborn']!),
        maltreatorParticipantId: id(s['parent']!),
        type: 'risk-of-harm',
      })
      .expect(ok(201));
    draft = await report();
    await api()
      .put(`/api/v1/intake/reports/${s['report']}/sdm`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({ answers: NO })
      .expect(ok(200));
    draft = await report();
    expect(draft.sdm.answers['roh-sen']).toBe(true);
    const screening = (
      await api()
        .get(`/api/v1/intake/reports/${s['report']}/screening`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    expect(screening).toMatchObject({ pathway: 'roh', responseHours: 48 });
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(ok(201));
  });

  it('screen-in opens the SEN service case: in-home tabs, 48-hour response timer, the alert', async () => {
    const pending = await report('supervisor');
    const decided = await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending.version))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id })
      .expect(ok(201));
    expect(decided.body).toMatchObject({ pathway: 'roh', investigationId: null });
    s['case'] = decided.body.serviceCaseId;
    const c = await caseView();
    expect(c).toMatchObject({
      caseLabel: 'Substance-exposed newborn service case',
      programArea: 'in-home-services',
      subProgramArea: 'services-to-family-and-children',
      status: 'open',
      senMembers: [{ personId: s['newborn'], name: 'SYN Nova Senfield' }],
    });
    expect(c.tabs).toContain('safe-care');
    // Increment 183 (ROH-25): the CJAMS case SDM and Social History tabs; no Participation tab.
    expect(c.tabs).toEqual(expect.arrayContaining(['sdm', 'social-history']));
    expect(c.tabs).not.toContain('participation');
    const response = c.timers.find((x: { key: string }) => x.key === 'response');
    const hours = (Date.parse(response.dueAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47);
    expect(hours).toBeLessThanOrEqual(48);
    // CJAMS: no Plan of Safe Care is needed to close a risk-of-harm case.
    expect(c.closureChecks.map((x: { key: string }) => x.key)).not.toContain('safe-care-plan-approved');
  });

  it('the Plan of Safe Care waits for an approved PADS assessment and a flagged newborn', async () => {
    const start = (childPersonId: string, expected: number) =>
      as('caseworker').then((auth) =>
        api()
          .post(`/api/v1/casework/cases/${s['case']}/safe-care-plans`)
          .set(auth)
          .send({ childPersonId })
          .expect(ok(expected)),
      );
    await start(s['newborn']!, 422);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/assessments`)
      .set(await as('caseworker'))
      .send({
        template: 'pads',
        // Increment 206: the Caregiver Substance Use Screening (casework.pads v2).
        answers: padsAnswers(s['newborn']!),
        supervisorId: t.users['supervisor']!.id,
      })
      .expect(ok(201));
    await start(s['newborn']!, 422);
    await approve('casework.assessment');
    s['plan'] = (await start(s['newborn']!, 201)).body.id;
  });

  it('the eight sections: Section I from the case, the supervisor chosen, "Review", approved', async () => {
    const context = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/safe-care-context`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    // Increment 183 (SEN-30): the worker's e-mail from the user directory, the newborn's address
    // from the person record (the directory has no phone number).
    expect(context.values).toMatchObject({
      today: expect.any(String),
      'posc.workerName': 'SYN caseworker',
      'posc.workerEmail': expect.stringMatching(/^syn-caseworker-.*@example\.test$/),
    });
    expect(context.values['posc.workerPhone']).toBeUndefined();
    expect(context.rows['posc.newborns']).toEqual([
      expect.objectContaining({
        name: 'SYN Nova Senfield',
        address: expect.stringMatching(/^1 SYN Sen Lane, Synville/),
      }),
    ]);
    const plans = async () =>
      (
        await api()
          .get(`/api/v1/casework/cases/${s['case']}/safe-care-plans`)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    let [plan] = await plans();
    expect(plan.checks.map((c: { key: string }) => c.key)).toEqual(['plan-recorded']);
    const save = async (answers: object, expected: number) =>
      api()
        .put(`/api/v1/casework/safe-care-plans/${s['plan']}/plan`)
        .set(await as('caseworker'))
        .set('If-Match', String(plan.version))
        .send({ answers })
        .expect(ok(expected));
    const answers = {
      planDate: '2020-01-01',
      substanceTypes: ['syn-substance-type-a'],
      team: [{ role: 'syn-team-role-a', roleNameTitle: 'SYN Nurse, Public health', contact: '000-000-0000' }],
      familyMembers: [{ member: s['parent'], healthNeeds: 'SYN: paediatric follow-up within a week.' }],
      otherServices: ['syn-other-service-a'],
      additionalComments: 'SYN: the family agreed to home visits.',
      consents: [{ client: s['parent'], consentRelease: 'yes' }],
      serviceStatusDecision: 'syn-service-status-a',
      workerDate: new Date().toISOString().slice(0, 10),
      workerSignature: SIGNATURE,
    };
    // Section III needs a family member; Section VIII the decision and the signature.
    await save({ ...answers, familyMembers: [] }, 422);
    await save(
      { ...answers, familyMembers: [{ member: t.users['caseworker']!.id, healthNeeds: 'SYN' }] },
      422,
    );
    await save(answers, 200);
    [plan] = await plans();
    // The date is today (the server's), not what was sent.
    expect(plan.plan.planDate).toBe(context.values.today);
    await api()
      .post(`/api/v1/casework/safe-care-plans/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(ok(201));
    [plan] = await plans();
    expect(plan.status).toBe('submitted');
    const inbox = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(inbox.body.find((a: { kind: string }) => a.kind === 'casework.safe-care-plan')?.assignedTo).toBe(
      t.users['supervisor']!.id,
    );
    await approve('casework.safe-care-plan');
    [plan] = await plans();
    expect(plan.status).toBe('approved');
  });
});
