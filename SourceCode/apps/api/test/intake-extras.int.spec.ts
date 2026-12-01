import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { ok } from './rfs-cjams-steps.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 98 (CJAMS intake): Quick Person Details resolved to a person on the report, the intake
 * Contact tab, and the CPS history clearance with an earlier report's case and finding. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Intake quick persons, contacts and history clearance', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());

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

  it('a quick person becomes a participant; contacts are recorded; earlier history is cleared', async () => {
    // An earlier report about the same child, screened in, with an indicated finding.
    const earlier = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const [allegationRow] = await tenantQuery<{ id: string; report_id: string }>(
      t.pool,
      t.agencyId,
      `SELECT a.id, a.report_id FROM intake.allegation a
         JOIN intake.report r ON r.id = a.report_id WHERE r.investigation_id = $1`,
      [earlier.investigationId],
    );
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO investigation.allegation_finding (id, agency_id, investigation_id, allegation_id, finding, rationale,
         finding_date, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'indicated', 'SYN rationale', current_date, $4, $4)`,
      [t.agencyId, earlier.investigationId, allegationRow!.id, t.users['caseworker']!.id],
    );

    // A new report: the screener notes a quick person while taking the call.
    const report = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    const base = `/api/v1/intake/reports/${report}`;
    const quick = async (body: object, expected: number) =>
      api()
        .post(`${base}/quick-persons`)
        .set(await as('intakeWorker'))
        .send(body)
        .expect(ok(expected));
    await quick({ givenName: 'SYN', familyName: 'Quickfield', roles: ['not-a-role'] }, 422);
    const card = (
      await quick({ givenName: 'SYN', familyName: 'Quickfield', age: 7, roles: ['alleged-victim'] }, 201)
    ).body.id as string;
    const spare = (await quick({ givenName: 'SYN', familyName: 'Sparefield', roles: ['other'] }, 201)).body
      .id as string;
    await api()
      .post(`${base}/quick-persons/${spare}/remove`)
      .set(await as('intakeWorker'))
      .expect(ok(201));
    // Searched and found: the earlier report's child.
    await api()
      .post(`${base}/quick-persons/${card}/resolve`)
      .set(await as('intakeWorker'))
      .send({ personId: earlier.child })
      .expect(ok(201));
    await api()
      .post(`${base}/quick-persons/${card}/resolve`)
      .set(await as('intakeWorker'))
      .send({ personId: earlier.child })
      .expect(ok(422));
    let view = (
      await api()
        .get(base)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    expect(view.quickPersons).toEqual([
      expect.objectContaining({ id: card, resolvedPersonId: earlier.child }),
    ]);
    const participant = view.participants.find((p: { personId: string }) => p.personId === earlier.child);
    expect(participant.roles).toEqual(['alleged-victim']);

    // The Contact tab: a call back to the reporter.
    const contact = async (body: object, expected: number) =>
      api()
        .post(`${base}/contacts`)
        .set(await as('intakeWorker'))
        .send(body)
        .expect(ok(expected));
    const good = {
      occurredAt: '2026-10-15T15:00:00Z',
      type: 'reporter-callback',
      method: 'phone',
      contactName: 'SYN Reporter',
      participantIds: [participant.id],
      summary: 'SYN: the reporter confirmed the address.',
    };
    await contact({ ...good, type: 'nope' }, 422);
    await contact({ ...good, occurredAt: '2999-01-01T00:00:00Z' }, 422);
    await contact({ ...good, participantIds: [earlier.investigationId] }, 422);
    await contact(good, 201);
    view = (
      await api()
        .get(base)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    expect(view.intakeContacts).toEqual([
      expect.objectContaining({ type: 'reporter-callback', contactName: 'SYN Reporter' }),
    ]);

    // History clearance: the child's earlier report, its case and the finding naming them.
    const history = (
      await api()
        .get(`${base}/history-clearance`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;
    const child = history.persons.find((p: { personId: string }) => p.personId === earlier.child);
    expect(child.reports).toEqual([
      expect.objectContaining({
        decision: 'screen-in',
        caseNumber: expect.stringMatching(/./),
        findings: [expect.objectContaining({ as: 'victim', finding: 'indicated' })],
      }),
    ]);

    // Increment 105 (CJAMS "Related cases"): once submitted, the new report shows on the earlier case.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE intake.report SET status = 'pending-approval' WHERE id = $1`,
      [report],
    );
    const earlierCase = (
      await api()
        .get(`/api/v1/investigation/cases/${earlier.investigationId}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(earlierCase.relatedCases).toEqual([
      expect.objectContaining({ reportId: report, decision: null, investigationId: null }),
    ]);
  });
});
