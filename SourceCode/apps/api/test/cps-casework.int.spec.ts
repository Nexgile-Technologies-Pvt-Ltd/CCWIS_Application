import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detailsOf } from './decision-rows.js';
import { draftNeglectReport, screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 89 (CJAMS CPS case work, from the training videos): the contact note (purposes,
 * location, start and end, initiated, completed, subjects; the initial face-to-face meets the
 * response timer) and the maltreatment allegation detail. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('CPS case work (CJAMS parity)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);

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

  it('keeps the worker Status and intake recommendation on the submission (video 1 f0070)', async () => {
    const { report } = await draftNeglectReport(api, as, 'Submissionrow');
    const view = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('intakeWorker'))
      .expect(200);
    const supervisor = await api()
      .get('/api/v1/platform/session')
      .set(await as('supervisor'))
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({ supervisorId: supervisor.body.userId, workerStatus: 'review' })
      .expect(201);
    const after = await api()
      .get(`/api/v1/intake/reports/${report}`)
      .set(await as('supervisor'))
      .expect(200);
    // The CJAMS Submission History's STATUS column (shared decision-history grid).
    expect(detailsOf(after.body, 'intake.screening')).toMatchObject({ status: 'review' });
  });

  it('records CJAMS contact notes and allegation detail', async () => {
    const { child, parent, investigationId } = await screenedInNeglectReport(
      api,
      as,
      t.users['caseworker']!.id,
    );
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const v0 = await view();
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    expect((await view()).timers.map((x: { key: string }) => x.key)).toEqual(
      expect.arrayContaining(['face-to-face', 'case-closure']),
    );

    // Increment 103 (CJAMS SUMMARY tab): the intake, and the danger-to-worker flag from worker safety.
    expect((await view()).intakeSummary).toMatchObject({
      reportNumber: expect.stringMatching(/./),
      channel: 'phone',
      dangerToWorker: false,
      // Video 1 f0081 "System Created Date" and f0242 (the allegation's default incident location).
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      incidentLocation: 'SYN family home',
    });
    await api()
      .post(`/api/v1/persons/${parent}/sections/safety`)
      .set(await as('caseworker'))
      .send({ question: 'danger-to-worker', answer: 'yes', reason: 'SYN: threatened staff before.' })
      .expect((r) => status(r, 201));
    expect((await view()).intakeSummary.dangerToWorker).toBe(true);
    // Increment 181 (CJAMS case Persons "Quick Person History", v1 f0082): the intake's quick persons.
    expect((await view()).intakeSummary.quickPersons).toEqual([]);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO intake.quick_person (id, agency_id, report_id, given_name, family_name, roles, created_by, updated_by)
       SELECT gen_random_uuid(), $1, i.report_id, 'SYN', 'Quickcase', ARRAY['alleged-victim'], $3, $3
         FROM investigation.investigation i WHERE i.id = $2`,
      [t.agencyId, investigationId, t.users['caseworker']!.id],
    );
    expect((await view()).intakeSummary.quickPersons).toEqual([
      expect.objectContaining({ givenName: 'SYN', familyName: 'Quickcase', roles: ['alleged-victim'] }),
    ]);
    // Increment 106 (CJAMS assign modal): each assignee's open CPS cases.
    const assignees = (
      await api()
        .get('/api/v1/investigation/cases/assignees')
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(
      assignees.find((u: { id: string }) => u.id === t.users['caseworker']!.id).caseload,
    ).toBeGreaterThanOrEqual(1);

    // Increment 104 (CJAMS Contacts sub-tabs): a meeting and a visitation log, validated by their forms.
    const record = async (kind: string, answers: object, expected: number) =>
      api()
        .post(`${base}/records/${kind}`)
        .set(await as('caseworker'))
        .send({ answers })
        .expect((r) => status(r, expected));
    await record('nonsense', {}, 422);
    await record('meeting', { meetingDate: '2026-10-16' }, 422);
    await record(
      'meeting',
      {
        meetingDate: '2026-10-16',
        completedByType: 'caseworker',
        completedByName: 'SYN Case Worker',
        meetingType: 'safety-planning',
        status: 'completed',
        participants: [child, parent],
        followUp: 'no',
      },
      201,
    );
    await record(
      'visitation-log',
      {
        client: '00000000-0000-7000-8000-000000000000',
        visitDate: '2026-10-16',
        status: 'completed',
        courtOrdered: 'no',
        supervision: 'supervised',
      },
      422,
    );
    await record(
      'visitation-log',
      {
        client: child,
        visitDate: '2026-10-16',
        status: 'completed',
        courtOrdered: 'no',
        supervision: 'supervised',
      },
      201,
    );
    expect((await view()).records.map((r: { kind: string }) => r.kind)).toEqual([
      'meeting',
      'visitation-log',
    ]);

    const contact = async (body: object, expected: number) =>
      api()
        .post(`${base}/contacts`)
        .set(await as('caseworker'))
        .send(body)
        .expect((r) => status(r, expected));
    // Increment 127: a contact falls between the report and now.
    const start = Date.now();
    const at = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
    const note = {
      type: 'initial-face-to-face',
      occurredAt: at(0),
      endedAt: at(1),
      purposes: ['cps'],
      locationCode: 'child-residence',
      direction: 'initiated',
      completed: true,
      participantPersonIds: [child],
      subjectPersonIds: [child, parent],
      narrative: 'SYN: met the child at home; the child appeared well.',
    };
    await contact({ ...note, endedAt: at(-1) }, 422);
    await contact({ ...note, occurredAt: '2020-01-01T12:00:00Z', endedAt: undefined }, 422);
    await contact({ ...note, occurredAt: at(60 * 24), endedAt: undefined }, 422);
    await contact({ ...note, purposes: ['not-a-purpose'] }, 422);
    await contact({ ...note, subjectPersonIds: ['00000000-0000-7000-8000-000000000000'] }, 422);
    // An attempted (not completed) initial face-to-face does not meet the response timer.
    await contact({ ...note, completed: false }, 201);
    expect((await view()).timers.map((x: { key: string }) => x.key)).toContain('face-to-face');
    await contact(note, 201);
    const after = await view();
    expect(after.timers.map((x: { key: string }) => x.key)).not.toContain('face-to-face');
    // Video 1 f0144: the met chip names the first completed face-to-face (not the attempted one).
    expect(after.responseMetAt).toBe(
      after.contacts.find((c: { completed: boolean }) => c.completed).occurredAt,
    );
    // The completion checklist counts the initial face-to-face as well (investigation.face-to-face-types).
    expect(after.prerequisites.find((p: { key: string }) => p.key === 'face-to-face-done')).toMatchObject({
      met: true,
    });
    const saved = after.contacts.find((c: { completed: boolean }) => c.completed);
    expect(saved).toMatchObject({
      purposes: ['cps'],
      locationCode: 'child-residence',
      direction: 'initiated',
      subjectPersonIds: [child, parent],
    });

    // Allegation detail, per allegation of the report.
    const allegationId = after.allegations[0].id as string;
    // The detail is an upsert: If-Match is its version, or 0 before the first save.
    const detail = async (id: string, body: object, expected: number) => {
      const allegation = (await view()).allegations.find((a: { id: string }) => a.id === id);
      const version = (allegation?.detail?.version as number | undefined) ?? 0;
      return api()
        .put(`${base}/allegations/${id}/detail`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    await detail('00000000-0000-7000-8000-000000000000', { approximate: true }, 422);
    await detail(allegationId, { incidentStart: '2026-10-10', incidentEnd: '2026-10-01' }, 422);
    await detail(
      allegationId,
      {
        incidentStart: '2026-10-10',
        incidentTime: '08:00',
        approximate: true,
        location: "SYN: the child's home",
        // Increment 153: a CJAMS list (code keys).
        injuryAreas: ['face'],
        characteristicsComment: 'SYN: left without food for a weekend.',
      },
      200,
    );
    await detail(allegationId, { providerInvolved: false, fatalityContributing: false }, 200);
    // Increment 132/142 (F4): If-Match is the detail's version; a stale one is a 409.
    const { version } = (await view()).allegations[0].detail;
    const withVersion = async (v: number, expected: number) =>
      api()
        .put(`${base}/allegations/${allegationId}/detail`)
        .set(await as('caseworker'))
        .set('If-Match', String(v))
        .send({ approximate: true })
        .expect((r) => status(r, expected));
    expect((await withVersion(version - 1, 409)).body.code).toBe('VERSION_CONFLICT');
    await withVersion(version, 200);
    expect((await view()).allegations[0].detail).toMatchObject({
      incidentStart: '2026-10-10',
      incidentTime: '08:00',
      approximate: true,
      characteristicsComment: 'SYN: left without food for a weekend.',
    });
  });
});
