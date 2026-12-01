import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 3 exit criterion: a report whose only allegation is risk of harm is accepted as non-CPS.
 * Increment 174 (CJAMS Risk of Harm document; application overview): screen-in opens a service case
 * in the casework module (Open, in-home tabs, the response timer), which closes with the
 * Status/Decision request, the four-item checklist and supervisor approval. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Non-CPS risk of harm service case end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  const reportVersion = async (id: string): Promise<number> =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body.version;

  const approve = async (kindPrefix: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind.startsWith(kindPrefix));
    expect(item, `pending ${kindPrefix}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' });
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      // Increment 174: the four CJAMS checklist items apply (the test default switches two off).
      { productDefaults: true, closureChecksRequired: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('stage 1: a risk-of-harm-only report is recommended as a non-CPS service case', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName: 'Harmwell', birthDate })
          .expect(201)
      ).body.id as string;
    s['report'] = report;
    s['child'] = await person('Ellis', '2018-06-09');
    s['parent'] = await person('Dana', '1988-01-30');
    for (const [personId, roles] of [
      [s['child'], ['alleged-victim']],
      [s['parent'], ['alleged-maltreator']],
    ] as const) {
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    }
    const view = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    const victim = view.body.participants.find((p: { personId: string }) => p.personId === s['child']);
    const maltreator = view.body.participants.find((p: { personId: string }) => p.personId === s['parent']);
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: '2026-10-01',
        reporterName: 'SYN Reporter',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative: the family is about to lose its housing; the child is not harmed.',
      })
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${report}/allegations`)
      .set(await as('intakeWorker'))
      .send({ victimParticipantId: victim.id, maltreatorParticipantId: maltreator.id, type: 'risk-of-harm' })
      .expect(201);
    const screening = await api()
      .get(`/api/v1/intake/reports/${report}/screening`)
      .set(await as('intakeWorker'))
      .expect(200);
    expect(screening.body).toMatchObject({ pathway: 'roh', onlyRiskOfHarm: true });
    expect(screening.body.ruleRef).toMatch(/^cps-ir\.screening-response@v\d+#risk-of-harm-only$/);
    const draft = await reportVersion(report);
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
  });

  it('stage 2 (increment 174, CJAMS): screen-in opens a risk-of-harm service case, not a CPS case', async () => {
    const pending = await reportVersion(s['report']!);
    const decided = await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id })
      .expect(201);
    expect(decided.body).toMatchObject({ pathway: 'roh', investigationId: null });
    s['case'] = decided.body.serviceCaseId;
    const view = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(view).toMatchObject({
      caseLabel: 'Risk of harm service case',
      programArea: 'in-home-services',
      subProgramArea: 'consolidated-services',
      // No accept step: assigned at approval, the case is Open.
      status: 'open',
      statusLabel: 'Open',
    });
    // The in-home tab set, and the intake's response time running on the case (5 days).
    expect(view.tabs).toEqual(
      expect.arrayContaining(['contacts', 'plan', 'safe-care', 'agreement', 'removal']),
    );
    expect(view.timers.map((x: { key: string }) => x.key)).toContain('response');
    // The four CJAMS checklist items, nothing else (no service plan or Plan of Safe Care to close).
    expect(view.closureChecks.map((c: { key: string }) => c.key)).toEqual([
      'no-open-custody',
      'assessments-decided',
      'persons-confirmed',
      'service-logs-complete',
    ]);
  });

  it('ROH-25 (increment 183): the case SDM and Social History tabs; the social history is versioned', async () => {
    const caseUrl = `/api/v1/casework/cases/${s['case']}`;
    const view = async () =>
      (
        await api()
          .get(caseUrl)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const before = await view();
    // Risk of Harm document image16/image13: SDM after Contacts, Social History after the plan.
    expect(before.tabs.slice(0, 5)).toEqual(['relationships', 'contacts', 'sdm', 'plan', 'social-history']);
    // The SDM tab shows the intake's screening tool: the case's intake is readable by the caseworker.
    await api()
      .get(`/api/v1/intake/reports/${before.reportId}`)
      .set(await as('caseworker'))
      .expect(200);
    // Increment 247 (OOH-37): one social history per child, so the child is required.
    const members = before.members as { personId: string; roles: string[] }[];
    const child = members.find((m) => m.roles.includes('child'))!.personId;
    const history = (placement: string, person: string | null = child) => ({
      ...(person ? { child: person } : {}),
      placement,
      familyHistory: 'SYN family history.',
      childDescription: 'SYN description of the child on entry.',
    });
    // The three CJAMS narratives are required.
    const short = await api()
      .post(`${caseUrl}/records/social-history`)
      .set(await as('caseworker'))
      .send({ answers: { child, placement: 'SYN only one answer' } })
      .expect(422);
    expect(short.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
      'childDescription',
      'familyHistory',
    ]);
    // Without a child, or with someone who is not on the case, it is refused.
    const noChild = await api()
      .post(`${caseUrl}/records/social-history`)
      .set(await as('caseworker'))
      .send({ answers: history('SYN no child.', null) })
      .expect(422);
    expect(noChild.body.details.map((d: { field: string }) => d.field)).toEqual(['child']);
    await api()
      .post(`${caseUrl}/records/social-history`)
      .set(await as('caseworker'))
      .send({ answers: history('SYN stranger.', '00000000-0000-4000-8000-000000000000') })
      .expect(422);
    for (const text of ['SYN first version.', 'SYN second version.'])
      await api()
        .post(`${caseUrl}/records/social-history`)
        .set(await as('caseworker'))
        .send({ answers: history(text) })
        .expect(201);
    const versions = (await view()).records.filter(
      (r: { formKey: string }) => r.formKey === 'casework.social-history',
    );
    // Oldest first; the child's latest is the current record, the earlier one stays (Select Record).
    expect(
      versions.map((r: { answers: { child: string; placement: string } }) => [
        r.answers.child,
        r.answers.placement,
      ]),
    ).toEqual([
      [child, 'SYN first version.'],
      [child, 'SYN second version.'],
    ]);
    // No approval step: nothing waits for the supervisor.
    const approvals = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(approvals.body.filter((a: { kind: string }) => a.kind.includes('social-history'))).toEqual([]);
  });

  it('stage 3–5: the checklist, the Status/Decision request and supervisor approval close the case', async () => {
    const caseUrl = `/api/v1/casework/cases/${s['case']}`;
    const request = async (expected: number) =>
      api()
        .post(`${caseUrl}/transitions/request-closure`)
        .set(await as('caseworker'))
        .send({ status: 'closed', decision: 'close-case', supervisorId: t.users['supervisor']!.id })
        .expect(expected);
    // Everyone on the case must be confirmed first.
    await request(422);
    for (const personId of [s['child'], s['parent']])
      await api()
        .post(`${caseUrl}/members/${personId}/confirm`)
        .set(await as('caseworker'))
        .expect(201);
    await request(201);
    expect((await approve('casework.closure')).status).toBe(201);
    const view = (
      await api()
        .get(caseUrl)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(view).toMatchObject({ status: 'closed', statusLabel: 'Closed', closureDecision: 'close-case' });
    expect(view.assignments.filter((a: { endedAt: string | null }) => !a.endedAt)).toEqual([]);
  });

  it('risk of harm is refused when the report has any other allegation', async () => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    for (const [personId, roles] of [
      [s['child'], ['alleged-victim']],
      [s['parent'], ['alleged-maltreator']],
    ] as const) {
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    }
    const view = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    const [victim, maltreator] = [s['child'], s['parent']].map((id) =>
      view.body.participants.find((p: { personId: string }) => p.personId === id),
    );
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: '2026-10-01',
        reporterName: 'SYN Reporter',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative: risk of harm and neglect reported together.',
      })
      .expect(200);
    for (const type of ['risk-of-harm', 'neglect']) {
      await api()
        .post(`/api/v1/intake/reports/${report}/allegations`)
        .set(await as('intakeWorker'))
        .send({ victimParticipantId: victim.id, maltreatorParticipantId: maltreator.id, type })
        .expect(201);
    }
    const draft = await reportVersion(report);
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    const pending = await reportVersion(report);
    const refused = await api()
      .post(`/api/v1/intake/reports/${report}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, pathway: 'roh' })
      .expect(422);
    expect(refused.body.details[0]).toMatchObject({ field: 'pathway', code: 'PATHWAY_NOT_ALLOWED' });
  });
});
