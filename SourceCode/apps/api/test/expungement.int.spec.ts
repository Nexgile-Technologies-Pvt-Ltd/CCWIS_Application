import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noteFields, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 6 exit criterion (CPS appeal and expungement, "Automatic expungement"): completed records
 * past their retention date are listed for review; a later report about the same people holds the
 * record; a due record is expunged by an appeal worker and flagged, never deleted. Retention dates are
 * moved into the past directly, since the real periods are years. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Retention review and expungement', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const cases: Record<string, { id: string; maltreator: string }> = {};

  const reportVersion = async (id: string): Promise<number> =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body.version;

  const approveFor = async (subject: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const items = list.body.filter((a: { link: string }) => a.link.includes(subject));
    for (const item of items) {
      await api()
        .post(`/api/v1/work/approvals/${item.id}/decide`)
        .set(await as('supervisor'))
        .set('If-Match', String(item.version))
        .send({ decision: 'approve', note: 'Synthetic review note' })
        .expect(201);
    }
  };

  /** A submitted CPS report naming the two people, with one allegation of the given type. */
  const submittedReport = async (child: string, parent: string, type: string): Promise<string> => {
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    for (const [personId, roles] of [
      [child, ['alleged-victim']],
      [parent, ['alleged-maltreator']],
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
    const [victim, maltreator] = [child, parent].map((id) =>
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
        narrative: 'SYN narrative for a retention test.',
      })
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${report}/allegations`)
      .set(await as('intakeWorker'))
      .send({ victimParticipantId: victim.id, maltreatorParticipantId: maltreator.id, type })
      .expect(201);
    const draft = await reportVersion(report);
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(draft))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    return report;
  };

  /** A completed, ruled-out investigation for a new household; returns the case and the maltreator. */
  const completedCase = async (familyName: string) => {
    const person = async (givenName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as('intakeWorker'))
          .send({ givenName, familyName, birthDate })
          .expect(201)
      ).body.id as string;
    const child = await person('Robin', '2017-05-05');
    const parent = await person('Sam', '1985-03-03');
    const report = await submittedReport(child, parent, 'physical-abuse');
    const pending = await reportVersion(report);
    const decided = await api()
      .post(`/api/v1/intake/reports/${report}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(pending))
      .send({ decision: 'screen-in', workerId: t.users['caseworker']!.id, pathway: 'ir' })
      .expect(201);
    const id = decided.body.investigationId as string;
    const caseUrl = `/api/v1/investigation/cases/${id}`;
    await api()
      .post(`${caseUrl}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${caseUrl}/relationships`)
      .set(await as('caseworker'))
      .send({ personAId: parent, personBId: child, type: 'parent' })
      .expect(201);
    await api()
      .post(`${caseUrl}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'home-visit',
        participantPersonIds: [child, parent],
        purposes: ['cps'],
        ...noteFields(new Date().toISOString(), [child]),
        narrative: 'SYN visit.',
      })
      .expect(201);
    await api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'safety', childPersonId: child, answers: { threatNone: true, decision: 'safe' } })
      .expect(201);
    await api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'risk', answers: { priorReports: 0, youngestChildAge: 9, riskLevel: 'low' } })
      .expect(201);
    await approveFor(id);
    const view = await api()
      .get(caseUrl)
      .set(await as('caseworker'))
      .expect(200);
    await api()
      .post(`${caseUrl}/findings`)
      .set(await as('caseworker'))
      .send({
        allegationId: view.body.allegations[0].id,
        finding: 'ruled-out',
        rationale: 'SYN rationale: no evidence found.',
      })
      .expect(201);
    await api()
      .post(`${caseUrl}/transitions/request-completion`)
      .set(await as('caseworker'))
      .send({ status: 'completed', recommendation: 'recommend-for-closure' })
      .expect(201);
    await approveFor(id);
    // The real period is 2 years for a ruled-out finding; move the date into the past.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE investigation.investigation SET expungement_eligible_on = '2000-01-01' WHERE id = $1`,
      [id],
    );
    return { id, child, maltreator: parent };
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        appeal: ROLE_GRANTS['appeal']!,
        special: [...ROLE_GRANTS['appeal']!, ['investigation.expunged.read', 'use']],
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        appealWorker: ['appeal'],
        specialUser: ['special'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a completed record past its retention date is due for expungement', async () => {
    cases['due'] = await completedCase('Retainmore');
    const review = await api()
      .get('/api/v1/investigation/expungement-review')
      .set(await as('appealWorker'))
      .expect(200);
    expect(review.body.find((r: { id: string }) => r.id === cases['due']!.id)).toMatchObject({
      state: 'due',
      eligibleOn: '2000-01-01',
      heldBy: null,
    });
    await api()
      .get('/api/v1/investigation/expungement-review')
      .set(await as('caseworker'))
      .expect(403);
  });

  it('a later report about the same person holds the record', async () => {
    cases['held'] = await completedCase('Keepalong');
    const c = cases['held'];
    const child = (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName: 'Wren', familyName: 'Laterfield', birthDate: '2019-01-01' })
        .expect(201)
    ).body.id as string;
    await submittedReport(child, c.maltreator, 'neglect');
    const review = await api()
      .get('/api/v1/investigation/expungement-review')
      .set(await as('appealWorker'))
      .expect(200);
    const row = review.body.find((r: { id: string }) => r.id === c.id);
    expect(row.state).toBe('held');
    expect(row.heldBy.reportNumber).toMatch(/^IR-/);
    await api()
      .post(`/api/v1/investigation/cases/${c.id}/transitions/expunge-retention`)
      .set(await as('appealWorker'))
      .send({ note: 'SYN retention review' })
      .expect(422);
  });

  it("increment 161: a legal hold on the case's documents suspends expungement until released", async () => {
    const c = cases['due']!;
    const [hold] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `INSERT INTO documents.legal_hold (id, agency_id, scope, subject_type, subject_id, reason, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'subject', 'investigation.case', $2, 'SYN pending appeal in court', $3, $3)
       RETURNING id`,
      [t.agencyId, c.id, t.users['supervisor']!.id],
    );
    const review = await api()
      .get('/api/v1/investigation/expungement-review')
      .set(await as('appealWorker'))
      .expect(200);
    expect(review.body.find((r: { id: string }) => r.id === c.id)).toMatchObject({
      state: 'held',
      legalHold: true,
    });
    await api()
      .post(`/api/v1/investigation/cases/${c.id}/transitions/expunge-retention`)
      .set(await as('appealWorker'))
      .send({ note: 'SYN retention review' })
      .expect(422);
    await tenantQuery(
      t.pool,
      t.agencyId,
      'UPDATE documents.legal_hold SET released_at = now() WHERE id = $1',
      [hold!.id],
    );
  });

  it('a due record is expunged by the appeal worker and flagged, not deleted', async () => {
    const c = cases['due']!;
    await api()
      .post(`/api/v1/investigation/cases/${c.id}/transitions/expunge-retention`)
      .set(await as('appealWorker'))
      .send({ note: 'SYN retention review: period ended, no later report' })
      .expect(201);
    // Increment 172 (CJAMS TC001): closed to everyone but holders of the expunged read.
    await api()
      .get(`/api/v1/investigation/cases/${c.id}`)
      .set(await as('appealWorker'))
      .expect(403);
    const view = await api()
      .get(`/api/v1/investigation/cases/${c.id}`)
      .set(await as('specialUser'))
      .expect(200);
    expect(view.body).toMatchObject({ status: 'expunged', expungementAction: 'retention-period-ended' });
    expect(view.body.history.map((h: { action: string }) => h.action)).toContain('investigation.expunged');
  });
});
