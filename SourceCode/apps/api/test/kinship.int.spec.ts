import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteFields, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 19 exit criterion (model2.json `kinship-navigation`, FD 04): a kinship navigation intake
 * opens a kinship case whose program (formal, informal) comes from the intake; the service plan has
 * no candidacy determination; changing the program needs a kinship navigation contact first.
 * Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Kinship navigation', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const caseUrl = () => `/api/v1/casework/cases/${s['case']}`;
  const program = async () =>
    (
      await api()
        .get(`${caseUrl()}/program`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        caseworker2: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('an approved kinship navigation intake opens an informal kinship case', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone', purpose: 'kinship-navigation' })
        .expect(201)
    ).body.id as string;
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: 'Kinfield', birthDate })
          .expect(201)
      ).body.id as string;
    s['child'] = await person('Quinn', '2016-05-05');
    s['caregiver'] = await person('Dana', '1958-06-06');
    for (const [personId, roles] of [
      [s['child'], ['child']],
      [s['caregiver'], ['caregiver']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    const version = async (who: string) =>
      (
        await api()
          .get(`/api/v1/intake/reports/${report}`)
          .set(await as(who))
          .expect(200)
      ).body.version as number;
    const v1 = await version('intakeWorker');
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v1))
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: '2026-10-01',
        reporterName: 'SYN Reporter',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN: a grandparent caring for a grandchild asks for help with school and benefits.',
        // Increment 173 (CJAMS Kinship image35): History Clearance Information is required.
        historyClearanceInfo: 'Not Available',
      })
      .expect(200);
    const vd = await version('intakeWorker');
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(vd))
      .send({
        // Increment 175 (CJAMS Kinship r7-14): the I&R Sub Type is required once I&R is chosen.
        answers: { requestType: 'ir', serviceTypeRequested: 'kinship-care-services' },
      })
      .expect(422);
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(vd))
      .send({
        answers: {
          requestType: 'ir',
          irSubType: 'informal',
          serviceTypeRequested: 'kinship-care-services',
          suggestedResource: 'relative',
          referralLocalDept: 'no',
          reasonNotReferring: 'SYN: the caregiver asked for information only.',
        },
      })
      .expect(200);
    // The Decision tab's SUB TYPES: "I&R Informal".
    const draft = (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    expect(draft.decisionRows).toEqual([
      { subType: 'informal', codeTable: 'kin-decision-subtype', recommendation: null },
    ]);
    expect(draft.intake.detailsLabel).toBe('Kinship Navigation');
    const v2 = await version('intakeWorker');
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v2))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    const pending = await version('supervisor');
    const decided = await api()
      .post(`/api/v1/intake/reports/${report}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id })
      .expect(201);
    s['case'] = decided.body.serviceCaseId;
    const c = (
      await api()
        .get(caseUrl())
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(c).toMatchObject({
      caseLabel: 'Kinship navigation case',
      programArea: 'kinship-navigation',
      subProgramArea: 'informal',
    });
    expect(c.forms.candidacy).toBe('');
    // Increment 25 (Q19-2): a kinship case shows only its own tabs.
    // Increment 125: the Relationship tab on every case type.
    expect(c.tabs).toEqual(['relationships', 'contacts', 'plan', 'signatures', 'closure']);
  });

  it('the kinship service plan needs goals, objectives and actions but no candidacy', async () => {
    const plan = (
      await api()
        .post(`${caseUrl()}/plans`)
        .set(await as('caseworker'))
        .send({
          name: 'SYN Family Service Plan',
          startOn: '2026-10-01',
          endOn: '2027-04-30',
          beneficiaryPersonIds: [s['caregiver']!],
        })
        .expect(201)
    ).body;
    const add = async (body: object) =>
      (
        await api()
          .post(`/api/v1/casework/plans/${plan.id}/items`)
          .set(await as('caseworker'))
          .send(body)
          .expect(201)
      ).body.id as string;
    const goal = await add({
      kind: 'goal',
      code: 'safely-at-home',
      status: 'in-progress',
      text: 'SYN: the caregiver has the support to keep caring for the child',
    });
    const objective = await add({
      kind: 'objective',
      parentId: goal,
      text: 'SYN: school enrollment settled',
      status: 'in-progress',
    });
    await add({
      kind: 'action',
      status: 'in-progress',
      parentId: objective,
      text: 'SYN: referral to the school liaison',
      responsible: 'Navigator',
      beneficiaryPersonIds: [s['caregiver']],
      responsiblePersonId: s['caregiver'],
      startOn: '2026-10-20',
      endOn: '2027-01-20',
    });
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
  });

  it('changing to the formal program needs a kinship navigation contact first', async () => {
    let p = await program();
    expect(p).toMatchObject({ subProgramArea: 'informal', codeTable: 'kin-program' });
    // Increment 190 (KIN-40): the CJAMS message and the service-log item (no logs yet: met).
    expect(p.checklistMessage).toMatch(/^A Check mark indicates that the activity has been completed/);
    expect(p.checks).toEqual([
      expect.objectContaining({ key: 'required-contact', met: false }),
      expect.objectContaining({ key: 'service-logs-ended', met: true }),
    ]);
    const change = async (subProgramArea: string, status: number) =>
      api()
        .post(`${caseUrl()}/program`)
        .set(await as('caseworker'))
        .send({ subProgramArea, reason: 'SYN: the family now needs ongoing formal support.' })
        .expect(status);
    await change('formal', 422);
    await api()
      .post(`${caseUrl()}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'attempted',
        // The CJAMS form ticks CPS first: the kinship purpose is the second one (increment 150).
        purposes: ['cps', 'kinship-navigation'],
        participantPersonIds: [s['caregiver']],
        ...noteFields(new Date(Date.now() - 60_000).toISOString(), [s['caregiver']!]),
        narrative: 'SYN: called the caregiver; left a message about the formal program.',
      })
      .expect(201);
    await change('not-a-program', 422);
    await change('informal', 422);
    await change('formal', 201);
    p = await program();
    expect(p.subProgramArea).toBe('formal');
    const history = (
      await api()
        .get(caseUrl())
        .set(await as('caseworker'))
        .expect(200)
    ).body.history.map((h: { action: string }) => h.action);
    expect(history).toContain('casework.program-changed');
  });
  it('increment 175 (CJAMS Case Assignment): fixed program, family worker first, one family worker', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone', purpose: 'kinship-navigation' })
        .expect(201)
    ).body.id as string;
    const reportView = async (who: string) =>
      (
        await api()
          .get(`/api/v1/intake/reports/${report}`)
          .set(await as(who))
          .expect(200)
      ).body;
    await api()
      .post(`/api/v1/intake/reports/${report}/participants`)
      .set(await as('intakeWorker'))
      .send({ personRole: 'in-household', personId: s['child'], roles: ['child'] })
      .expect(201);
    let v = await reportView('intakeWorker');
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v.version))
      .send({
        reporterName: 'SYN Reporter',
        reporterRole: 'other-relative',
        narrative: 'SYN: an aunt asks about benefits for her niece.',
        historyClearanceInfo: 'Not Available',
      })
      .expect(200);
    v = await reportView('intakeWorker');
    await api()
      .put(`/api/v1/intake/reports/${report}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v.version))
      .send({ answers: { requestType: 'kinship-navigation-services' } })
      .expect(200);
    v = await reportView('intakeWorker');
    expect(v.decisionRows[0]).toMatchObject({ subType: 'kinship-navigation-services' });
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v.version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    v = await reportView('supervisor');
    const caseId = (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String(v.version))
        .send({ decision: 'screen-in' })
        .expect(201)
    ).body.serviceCaseId as string;
    const options = (
      await api()
        .get(`/api/v1/casework/cases/${caseId}/assign-options`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    // Kinship Navigation Services: Program Area Kinship navigation, Sub Area None, not editable.
    expect(options).toMatchObject({
      programArea: 'kinship-navigation',
      subProgramArea: 'none',
      programEditable: false,
    });
    expect(options.responsibilities).toEqual(['family', 'child', 'administrative']);
    const team = (workers: { userId: string; responsibility: string }[], expected: number) =>
      as('supervisor').then((auth) =>
        api()
          .post(`/api/v1/casework/cases/${caseId}/assign-team`)
          .set(auth)
          .send({ workers, programArea: 'in-home-services', subProgramArea: 'family-preservation' })
          .expect(expected),
      );
    const worker = t.users['caseworker']!.id;
    const other = t.users['caseworker2']!.id;
    await team([{ userId: worker, responsibility: 'child' }], 422);
    await team([{ userId: worker, responsibility: 'primary' }], 422);
    await team(
      [
        { userId: worker, responsibility: 'family' },
        { userId: other, responsibility: 'family' },
      ],
      422,
    );
    await team([{ userId: worker, responsibility: 'family' }], 201);
    const c = (
      await api()
        .get(`/api/v1/casework/cases/${caseId}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    // The program sent by the browser is ignored: the intake's stays.
    expect(c).toMatchObject({ status: 'open', programArea: 'kinship-navigation', subProgramArea: 'none' });
  });
});
