import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteFields, startTenant, type SyntheticUser, type TestTenant, unmetRequired } from './support.js';

/**
 * Increment 2 exit criterion: a synthetic neglect report walks the CPS Alternative Response stages
 * through the API on the same report, case, approval queue and timers as CPS-IR; only configuration
 * differs (case workflow, AR summary form, routing table). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('CPS Alternative Response end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  const approve = async (who: string, kindPrefix: string, decision: 'approve' | 'return' = 'approve') => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind.startsWith(kindPrefix));
    expect(item, `pending ${kindPrefix}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic review note' });
  };

  /** A submitted neglect report with a victim, a maltreator and a school-age sibling. */
  const NAMES: Record<string, [string, string, string, string]> = {
    A: ['Arcase', 'Rowan', 'Sky', 'Morgan'],
    B: ['Pathwell', 'Indigo', 'Quinn', 'Harper'],
  };
  const neglectReport = async (tag: string) => {
    const [family, childName, siblingName, parentName] = NAMES[tag]!;
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: family, birthDate })
          .expect((res) => expect(res.status, JSON.stringify(res.body)).toBe(201))
      ).body.id as string;
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'other' })
        .expect(201)
    ).body.id as string;
    const child = await person(childName, '2019-03-14');
    const sibling = await person(siblingName, '2016-08-01');
    const parent = await person(parentName, '1990-11-20');
    const add = async (personId: string, roles: string[], extra: object = {}) =>
      api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles, ...extra })
        .expect(201);
    await add(child, ['alleged-victim']);
    await add(sibling, ['household-member']);
    await add(parent, ['alleged-maltreator'], { relationshipToVictim: 'parent' });
    const view = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    const victim = view.body.participants.find((p: { personId: string }) => p.personId === child);
    const maltreator = view.body.participants.find((p: { personId: string }) => p.personId === parent);
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({
        incidentLocation: 'SYN family home',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative: the children were left without food for a weekend.',
        reporterName: 'SYN Neighbour',
        reporterMandated: false,
        incidentDate: '2026-10-05',
      })
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${report}/allegations`)
      .set(await as('intakeWorker'))
      .send({ victimParticipantId: victim.id, maltreatorParticipantId: maltreator.id, type: 'neglect' })
      .expect(201);
    const draftVersion = await reportVersion(report);
    const submitted = await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draftVersion))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    expect(submitted.body.status).toBe('pending-approval');
    return { report, child, sibling, parent };
  };

  /** Reading the screening recommendation stores it, so decisions use the current version. */
  const reportVersion = async (id: string): Promise<number> =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body.version;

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

  it('coded fields only accept current code values (data quality)', async () => {
    const bad = await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'carrier-pigeon' })
      .expect(422);
    expect(bad.body.details[0]).toMatchObject({ field: 'channel', code: 'UNKNOWN_CODE' });
  });

  it('stages 1–2: screening recommends AR for neglect; screen-in opens a family assessment', async () => {
    const r = await neglectReport('A');
    Object.assign(s, { report: r.report, child: r.child, sibling: r.sibling, parent: r.parent });
    const screening = await api()
      .get(`/api/v1/intake/reports/${r.report}/screening`)
      .set(await as('supervisor'))
      .expect(200);
    expect(screening.body).toMatchObject({ responseHours: 120, pathway: 'ar' });
    const pending = await reportVersion(r.report);
    const decided = await api()
      .post(`/api/v1/intake/reports/${r.report}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, note: 'SYN low risk' })
      .expect(201);
    s['case'] = decided.body.investigationId;
    const view = await api()
      .get(`/api/v1/investigation/cases/${s['case']}`)
      .set(await as('caseworker'))
      .expect(200);
    expect(view.body).toMatchObject({
      pathway: 'ar',
      caseLabel: 'Family assessment',
      sections: { findings: false, summary: true, appeal: false },
    });
  });

  it('stages 3–5: accept, contact, relationship and assessments for every child in the household', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    await api()
      .post(`${caseUrl}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${caseUrl}/relationships`)
      .set(await as('caseworker'))
      .send({ personAId: s['parent'], personBId: s['child'], type: 'parent' })
      .expect(201);
    await api()
      .post(`${caseUrl}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'home-visit',
        participantPersonIds: [s['child'], s['sibling'], s['parent']],
        purposes: ['cps'],
        ...noteFields(new Date().toISOString(), [s['child']!]),
        narrative: 'SYN home visit with the family.',
      })
      .expect(201);
    const safety = async (childPersonId: string) =>
      api()
        .post(`${caseUrl}/assessments`)
        .set(await as('caseworker'))
        .send({ type: 'safety', childPersonId, answers: { threatNone: true, decision: 'safe' } })
        .expect(201);
    await safety(s['child']!);
    await api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'risk', answers: { priorReports: 0, youngestChildAge: 7, riskLevel: 'low' } })
      .expect(201);
    expect((await approve('supervisor', 'investigation.assessment')).status).toBe(201);
    expect((await approve('supervisor', 'investigation.assessment')).status).toBe(201);
    const view = await api()
      .get(caseUrl)
      .set(await as('caseworker'))
      .expect(200);
    const household = view.body.prerequisites.find(
      (p: { key: string }) => p.key === 'household-assessments-approved',
    );
    expect(household).toMatchObject({ met: false, detail: 'Safety 1 of 2; risk approved' });
    expect(view.body.prerequisites.map((p: { key: string }) => p.key)).not.toContain('findings-recorded');
    await safety(s['sibling']!);
    expect((await approve('supervisor', 'investigation.assessment')).status).toBe(201);
  });

  it('stages 7 and 9: findings are refused on AR; the AR summary is validated and recorded', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    // Increment 117: the API itself refuses a finding on a family assessment (CJAMS: no formal finding).
    const arCase = (
      await api()
        .get(caseUrl)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    await api()
      .post(`${caseUrl}/findings`)
      .set(await as('caseworker'))
      .send({
        allegationId: arCase.allegations[0].id,
        finding: 'indicated',
        rationale: 'SYN should be refused on AR.',
      })
      .expect(422);
    await api()
      .post(`${caseUrl}/transitions/request-completion`)
      .set(await as('caseworker'))
      .send({})
      .expect(422);
    await api()
      .put(`${caseUrl}/summary`)
      .set(await as('caseworker'))
      .set('If-Match', String(arCase.version))
      .send({ answers: { explanations: 'SYN only one field' } })
      .expect(422);
    await api()
      .put(`${caseUrl}/summary`)
      .set(await as('caseworker'))
      .set('If-Match', String(arCase.version))
      .send({
        answers: {
          explanations: 'SYN parent explained a missed pay cheque; children confirm.',
          referralReason: 'SYN neglect, low risk, no immediate safety threat.',
          participants: 'SYN parent, both children, school nurse.',
          servicesNeeded: true,
          servicesDetail: 'SYN referral to food bank and family support programme.',
        },
      })
      .expect(200);
    const view = await api()
      .get(caseUrl)
      .set(await as('caseworker'))
      .expect(200);
    expect(view.body.summary.formKey).toBe('cps-ar.summary');
    expect(unmetRequired(view.body.prerequisites)).toEqual([]);
  });

  it('stage 10: completion closes the case with no finding, no expungement date and no appeal', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    const requested = await api()
      .post(`${caseUrl}/transitions/request-completion`)
      .set(await as('caseworker'))
      .send({ note: 'SYN services in place' })
      .expect(201);
    expect(requested.body).toMatchObject({ status: 'completion-requested', disposition: 'no-finding' });
    expect((await approve('supervisor', 'investigation.completion')).status).toBe(201);
    const view = await api()
      .get(caseUrl)
      .set(await as('supervisor'))
      .expect(200);
    expect(view.body).toMatchObject({ status: 'completed', expungementEligibleOn: null, timers: [] });
    expect(view.body.availableActions).not.toContain('assign-appeal');
    const actions = view.body.history.map((h: { action: string }) => h.action);
    expect(actions).toEqual(
      expect.arrayContaining(['investigation.summary-saved', 'investigation.completed']),
    );
  });

  it('stage 6: an approved pathway change moves an AR case onto the investigation workflow', async () => {
    const r = await neglectReport('B');
    const pending = await reportVersion(r.report);
    const decided = await api()
      .post(`/api/v1/intake/reports/${r.report}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, pathway: 'ar' })
      .expect(201);
    const caseUrl = `/api/v1/investigation/cases/${decided.body.investigationId}`;
    await api()
      .post(`${caseUrl}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    const accepted = (
      await api()
        .get(caseUrl)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    await api()
      .put(`${caseUrl}/summary`)
      .set(await as('caseworker'))
      .set('If-Match', String(accepted.version))
      .send({ answers: {} })
      .expect(422);
    await api()
      .post(`${caseUrl}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'pathway-change', toValue: 'ir', reasonCode: 'new-information', note: 'SYN new injury' })
      .expect(201);
    // Increment 117: the inbox names the request (CJAMS Pathway Change Review).
    const inbox = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(inbox.find((a: { kind: string }) => a.kind === 'investigation.case-request')).toMatchObject({
      event: 'Pathway change review',
    });
    expect((await approve('supervisor', 'investigation.case-request')).status).toBe(201);
    const view = await api()
      .get(caseUrl)
      .set(await as('caseworker'))
      .expect(200);
    expect(view.body).toMatchObject({
      pathway: 'ir',
      caseLabel: 'Investigation',
      status: 'open',
      sections: { findings: true, summary: false, appeal: true },
    });
    // Increment 118: the people move to CPS / Investigative Response with the case.
    const assignments = (
      await api()
        .get(
          `/api/v1/person/program-assignments?recordType=investigation.case&recordId=${decided.body.investigationId}`,
        )
        .set(await as('caseworker'))
        .expect(200)
    ).body as { subProgramArea: string; active: boolean }[];
    expect(assignments.filter((x) => x.active).every((x) => x.subProgramArea === 'cps-ir')).toBe(true);
    expect(assignments.some((x) => !x.active && x.subProgramArea === 'cps-ar')).toBe(true);
  });
});
