import request from 'supertest';
import { noteFields, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 172: a completed CPS-IR case for the appeal and expungement tests — CJAMS
 * SuperUserExpungement TC002's household: one child and two alleged maltreators, each with a sexual
 * abuse and a physical abuse allegation, with the findings given. Synthetic data only.
 */
export interface AppealCase {
  id: string;
  child: string;
  m1: string;
  m2: string;
  /** Allegation ids by `m1-sexual`, `m1-physical`, `m2-sexual`, `m2-physical`. */
  allegations: Record<string, string>;
}

type T = TestTenant & { users: Record<string, SyntheticUser> };

/** `now` is the spec's clock (the contact is recorded at that instant). */
export function appealFlow(t: () => T, now: () => string) {
  const as = async (u: string) => ({ Authorization: `Bearer ${await t().token(t().users[u]!)}` });
  const api = () => request(t().app.getHttpServer());
  const caseUrl = (id: string) => `/api/v1/investigation/cases/${id}`;

  const approveFor = async (subject: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    for (const item of list.body.filter((a: { link: string }) => a.link.includes(subject)))
      await api()
        .post(`/api/v1/work/approvals/${item.id}/decide`)
        .set(await as('supervisor'))
        .set('If-Match', String(item.version))
        .send({ decision: 'approve', note: 'Synthetic review note' })
        .expect(201);
  };

  const person = async (givenName: string, familyName: string, birthDate: string) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName, familyName, birthDate })
        .expect(201)
    ).body.id as string;

  const reportVersion = async (id: string, user: string): Promise<number> =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as(user))
        .expect(200)
    ).body.version;

  /** The submitted report with the three people and four allegations; returns the report id. */
  const submittedReport = async (child: string, m1: string, m2: string): Promise<string> => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    for (const [personId, roles] of [
      [child, ['alleged-victim']],
      [m1, ['alleged-maltreator']],
      [m2, ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/participants`)
        .set(await as('intakeWorker'))
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    const draft = (
      await api()
        .get(`/api/v1/intake/reports/${report}`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    const part = (id: string) => draft.participants.find((p: { personId: string }) => p.personId === id).id;
    await api()
      .patch(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft.version))
      .send({
        incidentLocation: 'SYN family home',
        incidentDate: '2026-10-01',
        reporterName: 'SYN Reporter',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative for an appeal test.',
      })
      .expect(200);
    for (const [m, type] of [
      [m1, 'sexual-abuse'],
      [m1, 'physical-abuse'],
      [m2, 'sexual-abuse'],
      [m2, 'physical-abuse'],
    ] as const)
      await api()
        .post(`/api/v1/intake/reports/${report}/allegations`)
        .set(await as('intakeWorker'))
        .send({ victimParticipantId: part(child), maltreatorParticipantId: part(m), type })
        .expect(201);
    // The version is read first: supertest closes the server a finished request opened.
    const draftVersion = await reportVersion(report, 'intakeWorker');
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draftVersion))
      .send({ supervisorId: t().users['supervisor']!.id })
      .expect(201);
    return report;
  };

  /** The open case's casework before findings: relationships, a visit, approved assessments. */
  const casework = async (id: string, child: string, m1: string, m2: string) => {
    await api()
      .post(`${caseUrl(id)}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    for (const m of [m1, m2])
      await api()
        .post(`${caseUrl(id)}/relationships`)
        .set(await as('caseworker'))
        .send({ personAId: m, personBId: child, type: 'parent' })
        .expect(201);
    await api()
      .post(`${caseUrl(id)}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'home-visit',
        participantPersonIds: [child, m1, m2],
        purposes: ['cps'],
        ...noteFields(now(), [child]),
        narrative: 'SYN visit.',
      })
      .expect(201);
    await api()
      .post(`${caseUrl(id)}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'safety', childPersonId: child, answers: { threatNone: true, decision: 'safe' } })
      .expect(201);
    await api()
      .post(`${caseUrl(id)}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'risk', answers: { priorReports: 0, youngestChildAge: 9, riskLevel: 'low' } })
      .expect(201);
    await approveFor(id);
  };

  const completedCase = async (familyName: string, findings: Record<string, string>): Promise<AppealCase> => {
    const child = await person('Robin', familyName, '2016-04-04');
    const m1 = await person('Sam', familyName, '1984-02-02');
    const m2 = await person('Alex', familyName, '1986-06-06');
    const report = await submittedReport(child, m1, m2);
    const pending = await reportVersion(report, 'supervisor');
    const id = (
      await api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String(pending))
        .send({ decision: 'screen-in', workerId: t().users['caseworker']!.id, pathway: 'ir' })
        .expect(201)
    ).body.investigationId as string;
    await casework(id, child, m1, m2);
    const open = (
      await api()
        .get(caseUrl(id))
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const allegations: Record<string, string> = {};
    for (const a of open.allegations as { id: string; type: string; maltreatorPersonId: string }[]) {
      const key = `${a.maltreatorPersonId === m1 ? 'm1' : 'm2'}-${a.type.split('-')[0]}`;
      allegations[key] = a.id;
      await api()
        .post(`${caseUrl(id)}/findings`)
        .set(await as('caseworker'))
        .send({ allegationId: a.id, finding: findings[key], rationale: 'SYN rationale for the finding.' })
        .expect(201);
    }
    await api()
      .post(`${caseUrl(id)}/transitions/request-completion`)
      .set(await as('caseworker'))
      .send({ status: 'completed', recommendation: 'recommend-for-closure' })
      .expect(201);
    await approveFor(id);
    return { id, child, m1, m2, allegations };
  };

  return { as, api, caseUrl, completedCase };
}
