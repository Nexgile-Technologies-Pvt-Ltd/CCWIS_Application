import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ok } from './rfs-cjams-steps.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 114 (CJAMS intake Relationship tab): relationships among the people on a report,
 * labelled both ways by sex ("Mother" / "Daughter"; CPS-004: biological parent and child are not gendered); setting a pair again
 * replaces the earlier relationship; both people must be on the report. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Intake relationships', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']! },
      { intakeWorker: ['intake'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('ui settings: the section menu is vertical by default (increment 116)', async () => {
    const res = await api()
      .get('/api/v1/work/ui-settings')
      .set(await as('intakeWorker'))
      .expect(200);
    // Increment 126: the idle sign-out after 30 minutes, with a warning 2 minutes before.
    expect(res.body).toEqual(
      expect.objectContaining({ sectionMenu: 'vertical', idleMinutes: 30, idleWarningMinutes: 2 }),
    );
  });

  it('records, labels both ways and replaces a relationship between two people on the report', async () => {
    const auth = await as('intakeWorker');
    const person = async (givenName: string, birthDate: string, sex: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(auth)
          .send({ givenName, familyName: 'Relfield', birthDate, sex })
          .expect(201)
      ).body.id as string;
    const child = await person('SYN Ava', '2019-04-04', 'f');
    const mother = await person('SYN Mara', '1990-01-01', 'f');
    const outsider = await person('SYN Otto', '1980-01-01', 'm');
    const report = (
      await api().post('/api/v1/intake/reports').set(auth).send({ channel: 'phone' }).expect(201)
    ).body.id as string;
    const base = `/api/v1/intake/reports/${report}`;
    for (const [personId, roles] of [
      [child, ['alleged-victim']],
      [mother, ['alleged-maltreator']],
    ] as const)
      await api()
        .post(`${base}/participants`)
        .set(auth)
        .send({ personRole: 'in-household', personId, roles })
        .expect(201);
    const set = async (body: object, expected: number) =>
      api().post(`${base}/relationships`).set(auth).send(body).expect(ok(expected));

    await set({ personAId: mother, personBId: child, type: 'not-a-type' }, 422);
    await set({ personAId: outsider, personBId: child, type: 'parent' }, 422);
    await set({ personAId: mother, personBId: child, type: 'parent', isCaregiver: true }, 201);
    // The worker corrects it: the pair now has one relationship, the new one.
    await set({ personAId: mother, personBId: child, type: 'biological-parent', isCaregiver: true }, 201);

    const view = (await api().get(base).set(auth).expect(200)).body;
    expect(view.relationships).toEqual([
      expect.objectContaining({
        personAId: mother,
        personBId: child,
        type: 'biological-parent',
        aToB: 'Biological parent',
        bToA: 'Biological child',
        isCaregiver: true,
      }),
    ]);
  });
});
