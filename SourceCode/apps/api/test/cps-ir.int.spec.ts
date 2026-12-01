import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detailsOf } from './decision-rows.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 1 exit criterion: a synthetic report walks all 12 CPS-IR stages through the API, with
 * every approval bound in one queue, the submitter never approving, and every step audited.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('CPS Investigative Response end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  let reportVersion = 0;

  const approve = async (who: string, kindPrefix: string, decision: 'approve' | 'return' = 'approve') => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string; ownSubmission: boolean }) =>
      a.kind.startsWith(kindPrefix),
    );
    expect(item, `pending ${kindPrefix}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'Synthetic review note' });
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        appeal: ROLE_GRANTS['appeal']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        appealWorker: ['appeal'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('stage 1: intake worker drafts a report, finds or adds people and records the allegation', async () => {
    const created = await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'phone' })
      .expect(201);
    s['report'] = created.body.id;
    expect(created.body.reportNumber).toMatch(/^IR-\d{2}-\d{5}$/);
    const child = await api()
      .post('/api/v1/persons')
      .set(await as('intakeWorker'))
      .send({ givenName: 'Avery', familyName: 'Testcase', birthDate: '2024-05-02', sex: 'f' })
      .expect(201);
    const dup = await api()
      .post('/api/v1/persons')
      .set(await as('intakeWorker'))
      .send({ givenName: 'Avery', familyName: 'Testcase', birthDate: '2024-05-02' })
      .expect(409);
    expect(dup.body.details[0].code).toBe('POSSIBLE_DUPLICATE');
    const matches = await api()
      .get('/api/v1/persons/search?givenName=Avry&familyName=Testcase&birthDate=2024-05-02')
      .set(await as('intakeWorker'))
      .expect(200);
    expect(matches.body[0].id).toBe(child.body.id);
    const parent = await api()
      .post('/api/v1/persons')
      .set(await as('intakeWorker'))
      .send({ givenName: 'Jordan', familyName: 'Testcase', birthDate: '1995-02-10' })
      .expect(201);
    s['child'] = child.body.id;
    s['parent'] = parent.body.id;
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/participants`)
      .set(await as('intakeWorker'))
      .send({ personRole: 'in-household', personId: s['child'], roles: ['alleged-victim'] })
      .expect(201);
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/participants`)
      .set(await as('intakeWorker'))
      .send({
        personRole: 'in-household',
        personId: s['parent'],
        roles: ['alleged-maltreator'],
        relationshipToVictim: 'parent',
      })
      .expect(201);
    const view = await api()
      .get(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('intakeWorker'))
      .expect(200);
    const victim = view.body.participants.find((p: { personId: string }) => p.personId === s['child']);
    const maltreator = view.body.participants.find((p: { personId: string }) => p.personId === s['parent']);
    const patched = await api()
      .patch(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({
        incidentLocation: 'SYN family home',
        reporterRole: 'friend-neighbor',
        narrative: 'SYN narrative: reporter saw bruising on the child.',
        reporterName: 'SYN School counsellor',
        reporterMandated: true,
        incidentDate: '2026-10-06',
      })
      .expect(200);
    reportVersion = patched.body.version;
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/allegations`)
      .set(await as('intakeWorker'))
      .send({
        victimParticipantId: victim.id,
        maltreatorParticipantId: maltreator.id,
        type: 'physical-abuse',
      })
      .expect(201);
    const screening = await api()
      .get(`/api/v1/intake/reports/${s['report']}/screening`)
      .set(await as('intakeWorker'))
      .expect(200);
    expect(screening.body).toMatchObject({ responseHours: 24, pathway: 'ir' });
    expect(screening.body.ruleRef).toMatch(/^cps-ir\.screening-response@v\d+#abuse$/);
  });

  it('stage 1: submitting needs the current version, then goes to the supervisor', async () => {
    const view = await api()
      .get(`/api/v1/intake/reports/${s['report']}`)
      .set(await as('intakeWorker'))
      .expect(200);
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(reportVersion - 1))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(409);
    const submitted = await api()
      .post(`/api/v1/intake/reports/${s['report']}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(view.body.version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    expect(submitted.body.status).toBe('pending-approval');
    reportVersion = submitted.body.version;
  });

  it('stage 2: only a supervisor decides; screen-in opens the investigation for the chosen worker', async () => {
    await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(reportVersion))
      .send({ decision: 'screen-in' })
      .expect(403);
    const workers = await api()
      .get('/api/v1/users?capability=investigation.case.use')
      .set(await as('supervisor'))
      .expect(200);
    expect(workers.body.map((w: { id: string }) => w.id)).toContain(t.users['caseworker']!.id);
    const decided = await api()
      .post(`/api/v1/intake/reports/${s['report']}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(reportVersion))
      .send({
        decision: 'screen-in',
        workerId: t.users['caseworker']!.id,
        pathway: 'ir',
        note: 'Physical abuse, child under 3',
      })
      .expect(201);
    expect(decided.body.status).toBe('screened-in');
    s['case'] = decided.body.investigationId;
    expect(s['case']).toBeTruthy();
  });

  it('stage 3: the worker sees the face-to-face due date in their queue and accepts the case', async () => {
    const queue = await api()
      .get('/api/v1/work/queue')
      .set(await as('caseworker'))
      .expect(200);
    const items = [...queue.body.groups.today, ...queue.body.groups.new, ...queue.body.groups.upcoming];
    expect(items.some((i: { title: string }) => i.title.startsWith('Face-to-face contact'))).toBe(true);
    await api()
      .get(`/api/v1/investigation/cases/${s['case']}`)
      .set(await as('otherWorker'))
      .expect(403);
    await api()
      .post(`/api/v1/investigation/cases/${s['case']}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'phone',
        occurredAt: new Date().toISOString(),
        participantPersonIds: [s['parent']],
        narrative: 'x',
      })
      .expect(422);
    const accepted = await api()
      .post(`/api/v1/investigation/cases/${s['case']}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    expect(accepted.body.status).toBe('open');
    await api()
      .post(`/api/v1/investigation/cases/${s['case']}/relationships`)
      .set(await as('caseworker'))
      .send({ personAId: s['parent'], personBId: s['child'], type: 'parent' })
      .expect(201);
    // Relationships "breaking": recording the pair again (the other way) replaces it, as on the
    // intake; it used to add a second live row the parent and sibling rules read as well.
    await api()
      .post(`/api/v1/investigation/cases/${s['case']}/relationships`)
      .set(await as('caseworker'))
      .send({ personAId: s['child'], personBId: s['parent'], type: 'child' })
      .expect(201);
    const live = await tenantQuery<{ type: string }>(
      t.pool,
      t.agencyId,
      `SELECT type FROM person.relationship WHERE deleted_at IS NULL
         AND least(person_a_id, person_b_id) = least($1::uuid, $2::uuid)
         AND greatest(person_a_id, person_b_id) = greatest($1::uuid, $2::uuid)`,
      [s['parent'], s['child']],
    );
    expect(live.map((r) => r.type)).toEqual(['child']);
  });

  it('stage 4: a face-to-face contact with the child satisfies the response timer', async () => {
    await api()
      .post(`/api/v1/investigation/cases/${s['case']}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'home-visit',
        participantPersonIds: [s['child'], s['parent']],
        childSeenAlone: true,
        purposes: ['cps'],
        ...noteFields(new Date().toISOString(), [s['child']!]),
        narrative: 'SYN home visit; child seen alone.',
      })
      .expect(201);
    const view = await api()
      .get(`/api/v1/investigation/cases/${s['case']}`)
      .set(await as('caseworker'))
      .expect(200);
    expect(view.body.timers.map((x: { key: string }) => x.key)).not.toContain('face-to-face');
    expect(view.body.contacts[0].editable).toBe(true);
  });

  it('stages 5–7: assessments and a service connection need the supervisor; returns are possible', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    await api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'safety', childPersonId: s['child'], answers: { decision: 'not-a-code' } })
      .expect(422);
    const sa = await api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send({
        type: 'safety',
        childPersonId: s['child'],
        answers: {
          threatViolence: false,
          threatSupervision: true,
          decision: 'safe-with-plan',
          planSummary: 'SYN plan',
        },
      });
    expect(sa.status, JSON.stringify(sa.body)).toBe(201);
    await api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send({ type: 'risk', answers: { priorReports: 0, youngestChildAge: 2, riskLevel: 'moderate' } })
      .expect(201);
    await api()
      .post(`${caseUrl}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN family needs in-home support' })
      .expect(201);
    expect((await approve('supervisor', 'investigation.assessment')).status).toBe(201);
    expect((await approve('supervisor', 'investigation.assessment')).status).toBe(201);
    expect((await approve('supervisor', 'investigation.case-request', 'return')).status).toBe(201);
  });

  it('stages 8–9: a finding per allegation; completion is refused until every prerequisite is met', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    const before = await api()
      .get(caseUrl)
      .set(await as('caseworker'))
      .expect(200);
    const findings = before.body.prerequisites.find((p: { key: string }) => p.key === 'findings-recorded');
    expect(findings.met).toBe(false);
    await api()
      .post(`${caseUrl}/transitions/request-completion`)
      .set(await as('caseworker'))
      .send({})
      .expect(422);
    await api()
      .post(`${caseUrl}/findings`)
      .set(await as('caseworker'))
      .send({
        allegationId: before.body.allegations[0].id,
        finding: 'indicated',
        rationale: 'SYN rationale: injuries consistent with the report.',
      })
      .expect(201);
    const after = await api()
      .get(caseUrl)
      .set(await as('caseworker'))
      .expect(200);
    // An optional prerequisite (an enabled optional assessment, increment 212) does not hold completion.
    const blocking = (p: { met: boolean; optional?: boolean }) => !p.met && !p.optional;
    expect(after.body.prerequisites.filter(blocking)).toEqual([]);
  });

  it('stage 10: completion request, then supervisor approval closes the case with expungement date', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    const requested = await api()
      .post(`${caseUrl}/transitions/request-completion`)
      .set(await as('caseworker'))
      // Increment 153: CJAMS Status * and Disposition * (CPS-IR).
      .send({ note: 'SYN ready to close', status: 'completed', recommendation: 'recommend-for-closure' })
      .expect(201);
    expect(requested.body).toMatchObject({ status: 'completion-requested', disposition: 'indicated' });
    expect((await approve('supervisor', 'investigation.completion')).status).toBe(201);
    const view = await api()
      .get(caseUrl)
      .set(await as('supervisor'))
      .expect(200);
    // Increment 153: the header's Status / Decision reads "Completed / Recommend for closure".
    expect(view.body).toMatchObject({ status: 'completed', completionStatus: 'completed' });
    expect(view.body.recommendation).toBe('recommend-for-closure');
    // Video 1 f0266 (CJAMS DECISION grid): the completion request keeps the worker's comments too.
    const sent = detailsOf(view.body, 'investigation.completion');
    expect(sent).toMatchObject({ comments: 'SYN ready to close' });
    // Increment 120 (CJAMS): completion approval end-dates every assignment.
    expect(view.body.assignments.length).toBeGreaterThan(0);
    expect(
      view.body.assignments.every((a: { endReason: string | null }) => a.endReason === 'case-closed'),
    ).toBe(true);
    expect(
      Number(view.body.expungementEligibleOn.slice(0, 4)) - Number(view.body.report.receivedAt.slice(0, 4)),
    ).toBe(25);
    expect(view.body.availableActions).toContain('assign-appeal');
  });

  it('stages 11–12: appeal assignment, decision and expungement', async () => {
    const caseUrl = `/api/v1/investigation/cases/${s['case']}`;
    await api()
      .post(`${caseUrl}/transitions/assign-appeal`)
      .set(await as('supervisor'))
      .send({
        appealWorkerId: t.users['appealWorker']!.id,
        appellant: 'SYN Jordan Testcase',
        receivedOn: '2026-10-07',
        grounds: 'SYN disputes the finding',
      })
      .expect(201);
    const appeals = await api()
      .get('/api/v1/investigation/cases?scope=appeals')
      .set(await as('appealWorker'))
      .expect(200);
    expect(appeals.body.map((c: { id: string }) => c.id)).toContain(s['case']);
    // Increment 172: the appeal is recorded per allegation; the OAH decision changes its finding.
    const before = (
      await api()
        .get(caseUrl)
        .set(await as('appealWorker'))
    ).body;
    const allegation = before.appeals.rows[0].allegationId as string;
    const staged = await api()
      .put(`${caseUrl}/appeals/${allegation}/stages/administrative-hearing`)
      .set(await as('appealWorker'))
      .set('If-Match', String(before.version))
      .send({ answers: { hearingHeld: 'yes', hearingOn: '2026-10-20', decision: 'unsubstantiated' } })
      .expect(200);
    await api()
      .put(`${caseUrl}/appeals/${allegation}/finalize`)
      .set(await as('appealWorker'))
      .set('If-Match', String(staged.body.version))
      .send({ finalFinding: 'unsubstantiated', finalizedOn: '2026-10-21', approve: true })
      .expect(200);
    const decided = await api()
      .post(`${caseUrl}/transitions/decide-appeal`)
      .set(await as('appealWorker'))
      .send({ decision: 'modified', note: 'SYN new evidence' })
      .expect(201);
    expect(decided.body).toMatchObject({ status: 'appeal-decided', disposition: 'unsubstantiated' });
    const expunged = await api()
      .put(`${caseUrl}/appeals/${allegation}/expungement`)
      .set(await as('appealWorker'))
      .set('If-Match', String(decided.body.version))
      .send({ action: 'remove-maltreator', narrative: 'SYN court order' })
      .expect(200);
    expect(expunged.body.id).toBe(s['case']);
  });

  it('every step is in the audit timeline and published as an event', async () => {
    const view = await api()
      .get(`/api/v1/investigation/cases/${s['case']}`)
      .set(await as('supervisor'))
      .expect(200);
    const actions = view.body.history.map((h: { action: string }) => h.action);
    for (const a of [
      'report.submitted',
      'report.screen-in',
      'investigation.opened',
      'investigation.accepted',
      'investigation.contact-recorded',
      'investigation.assessment-approved',
      'investigation.completed',
      'investigation.appeal-stage-saved',
      'investigation.appeal-finalized',
      'investigation.appeal-decided',
      'investigation.allegation-expunged',
    ]) {
      expect(actions).toContain(a);
    }
    const events = await tenantQuery<{ event_name: string }>(
      t.pool,
      t.agencyId,
      'SELECT event_name FROM audit.outbox_event ORDER BY seq',
    );
    expect(events.map((e) => e.event_name)).toEqual(
      expect.arrayContaining([
        'intake.Report.ScreenedIn.v1',
        'investigation.Investigation.Completed.v1',
        'investigation.Allegation.Expunged.v1',
      ]),
    );
  });
});
