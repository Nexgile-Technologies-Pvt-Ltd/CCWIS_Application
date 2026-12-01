import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../src/modules/person/person.api.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 230 (OOH-D-46 person side, Q-9): the structured hospitalization health record. The
 * profile's health section takes `details.hospitalization` (ER visit, admission, hospital, type,
 * overstay, discharge …), checks codes and dates, derives the period, provider and description; the
 * person port's addHealthEvent stores the details another module passes, and endHealthEvent sets the
 * discharge date with the end. Only staff with the sensitive permission see or write them. Synthetic
 * data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = Record<string, unknown> & { id: string; version: number };

describe.skipIf(!url)('Structured hospitalization health record (increment 230)', () => {
  let t: T;
  let id = '';
  const as = async (u = 'worker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const base = () => `/api/v1/persons/${id}`;
  const health = async (u = 'worker') =>
    (
      await api()
        .get(`${base()}/profile`)
        .set(await as(u))
        .expect(200)
    ).body.sections.health as { restricted: boolean; items: Item[] };
  const add = async (body: object, expected = 201, u = 'worker') =>
    (
      await api()
        .post(`${base()}/sections/health`)
        .set(await as(u))
        .send(body)
        .expect(ok(expected))
    ).body;
  const stay = {
    erVisitOn: '2026-09-02',
    admittedOn: '2026-09-03',
    hospitalName: 'SYN General Hospital',
    hospitalizationType: 'medical',
    overstay: 'no' as 'yes' | 'no',
    reason: 'illness',
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        caseworker: ROLE_GRANTS['caseworker']!,
        nosensitive: ROLE_GRANTS['caseworker']!.filter(([key]) => key !== 'person.sensitive.read'),
      },
      { worker: ['caseworker'], other: ['nosensitive'] },
      { productDefaults: true },
    )) as T;
    id = (
      await api()
        .post('/api/v1/persons')
        .set(await as())
        .send({ givenName: 'SYN Harper', familyName: 'Synhospital', birthDate: '2014-04-04' })
        .expect(ok(201))
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('adds a hospitalization with details; period, provider and description come from them', async () => {
    const { id: itemId } = await add({ type: 'hospitalization', details: { hospitalization: stay } });
    const item = (await health()).items.find((i) => i.id === itemId)!;
    expect(item).toMatchObject({
      type: 'hospitalization',
      fromOn: '2026-09-02',
      toOn: null,
      provider: 'SYN General Hospital',
      details: { hospitalization: stay },
    });
    expect(item['description']).toBe(
      'Hospitalization at SYN General Hospital · type of hospitalization Medical · er visit date 2026-09-02 · ' +
        'admission date 2026-09-03 · reason for hospitalization Illness · overstay no',
    );
    // Other health records keep `{}`.
    const { id: other } = await add({ type: 'condition', description: 'SYN asthma' });
    expect((await health()).items.find((i) => i.id === other)!['details']).toEqual({});
    // The audit names the record, not its content (health is sensitive).
    const audit = await tenantQuery<{ after: Record<string, unknown> }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'person.health-added' AND entity_id = $1`,
      [id],
    );
    expect(audit.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(audit)).not.toContain('SYN General Hospital');
  });

  it('refuses details on another type, unknown codes, missing or out-of-order dates', async () => {
    const refused = async (body: object, field: string) => {
      const r = await add(body, 422);
      expect(JSON.stringify(r), field).toContain(field);
    };
    await refused({ type: 'condition', details: { hospitalization: stay } }, 'NOT_HOSPITALIZATION');
    await refused(
      { type: 'hospitalization', details: { hospitalization: { ...stay, hospitalizationType: 'syn-x' } } },
      'details.hospitalization.hospitalizationType',
    );
    await refused(
      {
        type: 'hospitalization',
        details: { hospitalization: { ...stay, erVisitOn: undefined, admittedOn: undefined } },
      },
      'details.hospitalization.admittedOn',
    );
    await refused(
      { type: 'hospitalization', details: { hospitalization: { ...stay, admittedOn: '2026-09-01' } } },
      'BEFORE_ER_VISIT',
    );
    await refused(
      { type: 'hospitalization', details: { hospitalization: { ...stay, dischargedOn: '2026-09-01' } } },
      'BEFORE_ADMISSION',
    );
    await refused(
      { type: 'hospitalization', details: { hospitalization: { ...stay, dischargedOn: '2099-01-01' } } },
      'IN_FUTURE',
    );
    await refused(
      { type: 'hospitalization', details: { hospitalization: { ...stay, overstayReason: 'no-placement' } } },
      'NOT_OVERSTAY',
    );
    // A record without details still needs its description.
    await refused({ type: 'condition' }, 'description');
  });

  it('keeps details on a change that does not send them, replaces them when sent, clears them on a new type', async () => {
    const { id: itemId } = await add({ type: 'hospitalization', details: { hospitalization: stay } });
    const put = async (body: object) => {
      const item = (await health()).items.find((i) => i.id === itemId)!;
      await api()
        .put(`${base()}/sections/health/${itemId}`)
        .set(await as())
        .set('If-Match', String(item.version))
        .send(body)
        .expect(ok(200));
      return (await health()).items.find((i) => i.id === itemId)!;
    };
    let item = await put({ type: 'hospitalization', description: 'SYN stay', fromOn: '2026-09-02' });
    expect(item).toMatchObject({ description: 'SYN stay', details: { hospitalization: stay } });
    const discharged = {
      ...stay,
      overstay: 'yes',
      overstayStartOn: '2026-09-10',
      dischargedOn: '2026-09-20',
    };
    item = await put({
      type: 'hospitalization',
      description: 'SYN stay',
      details: { hospitalization: discharged },
    });
    expect(item).toMatchObject({ toOn: '2026-09-20', details: { hospitalization: discharged } });
    item = await put({ type: 'condition', description: 'SYN recorded in error as a stay' });
    expect(item['details']).toEqual({});
  });

  it('is hidden from and refused to staff without the sensitive permission', async () => {
    expect(await health('other')).toEqual({ restricted: true, items: [] });
    await add({ type: 'hospitalization', details: { hospitalization: stay } }, 403, 'other');
  });

  it('the person port stores details from another module; ending the event sets the discharge date', async () => {
    const run = <R>(
      work: (p: PersonDirectory, tx: Parameters<Parameters<UnitOfWork['run']>[1]>[0]) => Promise<R>,
    ) =>
      t.app
        .get(UnitOfWork)
        .run({ agencyId: t.agencyId, userId: t.users['worker']!.id, correlationId: 'syn-230' }, (tx) =>
          work(t.app.get<PersonDirectory>(PERSON_DIRECTORY), tx),
        );
    const hospitalization = { ...stay, livingArrangementId: '01900000-0000-7000-8000-000000000230' };
    const recordId = await run((p, tx) =>
      p.addHealthEvent(tx, id, {
        type: 'hospitalization',
        description: 'SYN hospital stay while in care',
        provider: stay.hospitalName,
        fromOn: '2026-09-02',
        details: { hospitalization },
      }),
    );
    expect((await health()).items.find((i) => i.id === recordId)!['details']).toEqual({ hospitalization });
    await run((p, tx) => p.endHealthEvent(tx, id, recordId, '2026-09-25'));
    expect((await health()).items.find((i) => i.id === recordId)).toMatchObject({
      toOn: '2026-09-25',
      details: { hospitalization: { ...hospitalization, dischargedOn: '2026-09-25' } },
    });
    // A record without hospitalization details keeps `{}` when it ends.
    const plain = await run((p, tx) =>
      p.addHealthEvent(tx, id, { type: 'hospitalization', description: 'SYN stay', fromOn: '2026-09-02' }),
    );
    await run((p, tx) => p.endHealthEvent(tx, id, plain, '2026-09-04'));
    expect((await health()).items.find((i) => i.id === plain)).toMatchObject({
      toOn: '2026-09-04',
      details: {},
    });
    // Malformed details from another module are refused as a validation error.
    await expect(
      run((p, tx) =>
        p.addHealthEvent(tx, id, {
          type: 'hospitalization',
          description: 'SYN stay',
          fromOn: '2026-09-02',
          details: { hospitalization: { ...stay, overstay: 'maybe' as 'yes' } },
        }),
      ),
    ).rejects.toMatchObject({ name: 'ValidationError' });
  });
});
