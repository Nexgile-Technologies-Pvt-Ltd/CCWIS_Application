import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 87 (CJAMS intake record, from the training videos): the structured reporter, unknown
 * reporter, acknowledgement letter, approximate incident date, restricted flag, head of household,
 * and the list columns (purpose, head of household, prior reports, decision due). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Intake record (CJAMS parity)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const view = async (id: string) =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as('intakeWorker'))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']!, casesup: ROLE_GRANTS['casesup']! },
      { intakeWorker: ['intake'], supervisor: ['casesup'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('records the reporter, flags and head of household; the list shows prior reports and the decision due', async () => {
    const { report } = await draftNeglectReport(api, as);
    const patch = async (body: object, expected: number) => {
      const v = await view(report);
      return api()
        .patch(`/api/v1/intake/reports/${report}`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(v.version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    await patch({ reporterRole: 'not-a-role' }, 422);
    await patch({ reporterDetails: { email: 'not-an-email' } }, 422);
    await patch(
      {
        channel: 'email',
        reporterRole: 'education',
        reporterUnknown: false,
        acknowledgementLetter: false,
        incidentDateApproximate: true,
        restricted: true,
        reporterDetails: {
          givenName: 'SYN Casey',
          familyName: 'Teacher',
          organization: 'SYN Elementary',
          phone: '555-0100',
          email: 'syn.reporter@example.invalid',
        },
      },
      200,
    );
    const v = await view(report);
    expect(v).toMatchObject({
      channel: 'email',
      reporterRole: 'education',
      reporterName: 'SYN Casey Teacher',
      acknowledgementLetter: false,
      incidentDateApproximate: true,
      restricted: true,
      reporterDetails: { organization: 'SYN Elementary' },
    });

    // One head of household per report.
    const [first, second] = v.participants as { id: string }[];
    // The head of household names the report's version.
    const hoh = async (participantId: string | null, expected: number) => {
      const { version } = await view(report);
      return api()
        .put(`/api/v1/intake/reports/${report}/head-of-household`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(version))
        .send({ participantId })
        .expect((r) => status(r, expected));
    };
    await hoh('00000000-0000-7000-8000-000000000000', 422);
    await hoh(first!.id, 200);
    await hoh(second!.id, 200);
    const heads = (await view(report)).participants.filter(
      (p: { headOfHousehold: boolean }) => p.headOfHousehold,
    );
    expect(heads.map((p: { id: string }) => p.id)).toEqual([second!.id]);

    // A second report about the same family: the list shows one prior report and, once submitted,
    // when the screening decision is due.
    const later = (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'phone' })
        .expect(201)
    ).body.id as string;
    const personId = (await view(report)).participants[0].personId as string;
    await api()
      .post(`/api/v1/intake/reports/${later}/participants`)
      .set(await as('intakeWorker'))
      .send({ personRole: 'in-household', personId, roles: ['alleged-victim'] })
      .expect(201);
    const submitted = await view(report);
    await api()
      .post(`/api/v1/intake/reports/${report}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(submitted.version))
      .send({ supervisorId: t.users['supervisor']!.id })
      .expect(201);
    const list = (
      await api()
        .get('/api/v1/intake/reports?scope=recent')
        .set(await as('supervisor'))
        .expect(200)
    ).body as {
      id: string;
      priorReports: number;
      headOfHousehold: string | null;
      decisionDueAt: string | null;
      purpose: string;
    }[];
    const row = (id: string) => list.find((r) => r.id === id)!;
    expect(row(later).priorReports).toBe(1);
    expect(row(report)).toMatchObject({ priorReports: 0, purpose: 'cps' });
    expect(row(report).headOfHousehold).toMatch(/Removalfield/);
    expect(row(report).decisionDueAt).not.toBeNull();
    expect(row(later).decisionDueAt).toBeNull();
  });
});
