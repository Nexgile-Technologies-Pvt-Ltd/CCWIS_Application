import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 246 (out-of-home part B, B1): the supervisor's assign inbox. The service case list
 * carries each case's type and its configured label (the TYPE column and the ASSIGN ADOPTION CASE
 * tab), and a case Case Connect opens waits in the team list, to be assigned. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
interface Row {
  id: string;
  status: string;
  caseType: string;
  caseLabel: string;
  programArea: string;
}

describe.skipIf(!url)('Increment 246: assign inbox', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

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
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id, 'Oakridge');
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection' })
      .expect(201);
    const status = (
      await api()
        .get(`${inv}/case-connect`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    const result = (
      await api()
        .post(`${inv}/requests/${status.request.id}/connect`)
        .set(await as('supervisor'))
        .send({ existingCaseId: null })
        .expect(201)
    ).body;
    s['serviceCase'] = result.serviceCaseId;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lists the connected case to be assigned, with its type and configured label', async () => {
    const team = (
      await api()
        .get('/api/v1/casework/cases?scope=team')
        .set(await as('supervisor'))
        .expect(200)
    ).body as Row[];
    const row = team.find((r) => r.id === s['serviceCase']);
    expect(row).toMatchObject({ status: 'to-be-assigned', caseType: expect.any(String) });
    // The label comes from casework.case-config, not the type key.
    expect(row!.caseLabel).toEqual(expect.any(String));
    expect(row!.caseLabel.length).toBeGreaterThan(0);
    expect(row!.caseLabel).not.toBe(row!.caseType);
  });

  it('a caseworker sees no team case they are not on', async () => {
    const team = (
      await api()
        .get('/api/v1/casework/cases?scope=team')
        .set(await as('caseworker'))
        .expect(200)
    ).body as Row[];
    expect(team.some((r) => r.id === s['serviceCase'])).toBe(false);
  });
});
