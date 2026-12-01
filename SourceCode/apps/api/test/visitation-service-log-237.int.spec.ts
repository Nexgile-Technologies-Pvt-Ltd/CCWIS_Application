import { PROVIDER_INTERFACE_GRANTS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approvedRemoval, caseView, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 237 (OOH-39, OOH-41; spec part B, B12 and B13): a child in out-of-home care needs a
 * visitation plan, which takes every B12 field; the service log records vendor services (a provider
 * found by name or service type) and agency-provided services, with the program name from the
 * child's program assignment, the date referred set automatically, the B13 messages and no
 * overlapping estimated periods. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

interface Problem {
  message: string;
  details: { field: string; message: string }[];
}

describe.skipIf(!url)('Increment 237: visitation plan and vendor service log', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const status = (expected: number) => (r: request.Response) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const caseUrl = () => `/api/v1/casework/cases/${s['case']}`;
  const post = async (path: string, body: object, expected: number) =>
    (
      await api()
        .post(`${caseUrl()}/${path}`)
        .set(await as('caseworker'))
        .send(body)
        .expect(status(expected))
    ).body;
  const logs = async () =>
    (
      await api()
        .get(`${caseUrl()}/service-logs`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        'provider-interface': PROVIDER_INTERFACE_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        interface: ['provider-interface'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Thornbury');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    for (const [externalId, name, services] of [
      ['SYN-VND-237A', 'SYN Counseling Center', ['counseling']],
      ['SYN-VND-237B', 'SYN Tutoring Hub', ['tutoring']],
    ] as const) {
      const r = await api()
        .put(`/api/v1/provider/providers/by-external-id/${externalId}`)
        .set({ ...(await as('interface')), 'If-Match': '0' })
        .send({
          name,
          type: 'residential',
          licenceStatus: 'licensed',
          capacity: 0,
          county: 'Demo County',
          searchAttributes: { serviceTypes: [...services] },
        })
        .expect(status(200));
      s[externalId] = r.body.id;
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  it('asks for a visitation plan for a child in care and takes every B12 field', async () => {
    expect((await caseView(api, as, s['case']!)).visitationPlanNeeded).toEqual([]);
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    expect((await caseView(api, as, s['case']!)).visitationPlanNeeded).toEqual([
      { personId: s['child'], message: 'A child in out-of-home care must have a visitation plan.' },
    ]);
    const base = {
      childPersonId: s['child'],
      establishedOn: '2026-11-02',
      personIds: [s['parent']],
      courtOrdered: 'yes',
      conditions: 'supervised',
      conditionsExplanation: 'SYN: a worker stays in the room.',
      frequency: 'weekly',
      duration: 'two-hours',
      scheduleExplanation: 'SYN: Saturday mornings.',
      locations: ['agency-office', 'community'],
      childTransport: 'agency',
      childTransportExplanation: 'SYN: the worker drives the child.',
      parentTransport: 'public-transport',
      parentTransportExplanation: 'SYN: bus pass provided.',
      details: 'SYN: weekly supervised family time.',
    };
    // The child is not a person involved; codes are checked; the court can order no visits.
    await post('visitation-plans', { ...base, personIds: [s['child']] }, 422);
    await post('visitation-plans', { ...base, duration: 'all-week' }, 422);
    const ordered = (await post(
      'visitation-plans',
      { ...base, courtOrdered: 'ordered-not-to-visit' },
      422,
    )) as Problem;
    expect(ordered.details[0]).toMatchObject({ field: 'noVisits' });
    const created = await post('visitation-plans', base, 201);
    const view = await caseView(api, as, s['case']!);
    expect(view.visitationPlanNeeded).toEqual([]);
    const plan = view.visitationPlans.find((v: { id: string }) => v.id === created.id);
    expect(plan).toMatchObject({
      personIds: [s['parent']],
      courtOrdered: 'yes',
      noVisits: false,
      conditions: 'supervised',
      supervised: true,
      duration: 'two-hours',
      locations: ['agency-office', 'community'],
      childTransport: 'agency',
      parentTransport: 'public-transport',
      visitor: null,
    });
    // No visits allowed: no schedule is kept, and the plan is explained.
    await api()
      .put(`${caseUrl()}/visitation-plans/${created.id}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(plan.version) })
      .send({ ...base, courtOrdered: 'ordered-not-to-visit', noVisits: true, details: 'SYN: court order.' })
      .expect(status(200));
    expect(
      (await caseView(api, as, s['case']!)).visitationPlans.find((v: { id: string }) => v.id === created.id),
    ).toMatchObject({
      noVisits: true,
      frequency: null,
      locations: [],
      childTransport: null,
      supervised: false,
    });
  });

  it('finds a vendor by name or service type and records the service with the B13 rules', async () => {
    const find = async (q: Record<string, string>) =>
      (
        await api()
          .get(`${caseUrl()}/service-providers`)
          .query(q)
          .set(await as('caseworker'))
          .expect(200)
      ).body as { id: string; externalId: string; name: string }[];
    expect((await find({ name: 'counsel' })).map((p) => p.externalId)).toEqual(['SYN-VND-237A']);
    expect((await find({ serviceType: 'tutoring' })).map((p) => p.externalId)).toEqual(['SYN-VND-237B']);
    expect(await find({})).toEqual([]);

    const { programs } = await logs();
    const program = programs.find((p: { personId: string }) => p.personId === s['child']);
    expect(program?.label).toBeTruthy();
    // B13: Frequency* and Duration* with their messages, and the vendor fields.
    const missing = (await post('service-logs', { kind: 'vendor' }, 422)) as Problem;
    expect(missing.details.map((d) => d.field)).toEqual([
      'providerId',
      'serviceType',
      'programAssignmentId',
      'frequency',
      'duration',
      'estimatedStart',
      'estimatedEnd',
    ]);
    expect(missing.details.find((d) => d.field === 'frequency')?.message).toBe(
      'Please enter valid Frequency.',
    );
    expect(missing.details.find((d) => d.field === 'duration')?.message).toBe('Please enter valid Duration.');
    const vendor = {
      kind: 'vendor',
      providerId: s['SYN-VND-237A'],
      serviceType: 'counseling',
      programAssignmentId: program.id,
      frequency: 'Weekly',
      duration: '1 hour',
      estimatedStart: '2026-11-09T15:00:00.000Z',
      estimatedEnd: '2026-12-09T16:00:00.000Z',
    };
    // The program assignment must be the client's: the parent's own services are someone else's.
    await post('service-logs', { ...vendor, personIds: [s['parent']] }, 422);
    await post('service-logs', { ...vendor, estimatedEnd: vendor.estimatedStart }, 422);
    const added = await post('service-logs', vendor, 201);
    // No overlapping estimated dates and times for the same client's same service.
    const clash = (await post(
      'service-logs',
      { ...vendor, estimatedStart: '2026-12-01T15:00:00.000Z', estimatedEnd: '2026-12-20T15:00:00.000Z' },
      422,
    )) as Problem;
    expect(clash.details[0]).toMatchObject({ field: 'estimatedStart' });
    expect(clash.message).toContain('overlap');
    // Back to back is not an overlap.
    await post(
      'service-logs',
      { ...vendor, estimatedStart: vendor.estimatedEnd, estimatedEnd: '2027-01-09T16:00:00.000Z' },
      201,
    );
    // Agency provided (unpaid): no provider, the service named by the worker.
    await post(
      'service-logs',
      {
        kind: 'agency',
        service: 'SYN parenting group',
        personIds: [s['parent']],
        frequency: 'Twice a month',
        duration: '2 hours',
        estimatedStart: '2026-11-10T17:00:00.000Z',
        estimatedEnd: '2026-12-10T19:00:00.000Z',
      },
      201,
    );

    const grid = (await logs()).logs as Record<string, unknown>[];
    const row = grid.find((l) => l['id'] === added.id)!;
    expect(row).toMatchObject({
      kind: 'vendor',
      service: 'Counseling',
      providerExternalId: 'SYN-VND-237A',
      providerName: 'SYN Counseling Center',
      programName: program.label,
      frequency: 'Weekly',
      duration: '1 hour',
      plannedStart: '2026-11-09',
      personIds: [s['child']],
    });
    expect(row['referredOn']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Update: the actual begin and end and the service end reason.
    await api()
      .put(`${caseUrl()}/service-logs/${added.id}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(row['version']) })
      .send({ actualStart: '2026-11-09', actualEnd: '2026-12-09', endReason: 'not-a-reason' })
      .expect(status(422));
    await api()
      .put(`${caseUrl()}/service-logs/${added.id}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(row['version']) })
      .send({ actualStart: '2026-11-09', actualEnd: '2026-12-09', endReason: 'completed', frequency: '' })
      .expect(status(422));
    await api()
      .put(`${caseUrl()}/service-logs/${added.id}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(row['version']) })
      .send({ actualStart: '2026-11-09', actualEnd: '2026-12-09', endReason: 'completed' })
      .expect(status(200));
    expect(
      ((await logs()).logs as Record<string, unknown>[]).find((l) => l['id'] === added.id),
    ).toMatchObject({
      actualStart: '2026-11-09',
      actualEnd: '2026-12-09',
      endReason: 'completed',
      endReasonLabel: 'Service completed',
    });
    // Audited (PR6): the add and the updates.
    const actions = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action LIKE 'casework.service-log-%'`,
      [s['case']],
    );
    expect(new Set(actions.map((a) => a.action))).toEqual(
      new Set(['casework.service-log-added', 'casework.service-log-updated']),
    );
  });
});
