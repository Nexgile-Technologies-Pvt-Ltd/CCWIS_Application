import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 182 (video 1.7 reopened): the name search scored any 500 people whose name started with
 * the same letter, in no order, so with many people an exact given and family name could be missed
 * (global search and the intake duplicate check). The candidates now come in fixed tiers. The
 * tenant holds 900 people with the same initial, all added before the person searched for. Synthetic
 * data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Match = { id: string; givenName: string; familyName: string; score: number };

describe.skipIf(!url)('Person name search: more than 500 same-initial people (increment 182)', () => {
  let t: T;
  let target = '';
  let twin = '';
  const as = async () => ({ Authorization: `Bearer ${await t.token(t.users['intakeWorker']!)}` });
  const api = () => request(t.app.getHttpServer());
  const search = async (query: Record<string, string>) =>
    (
      await api()
        .get('/api/v1/persons/search')
        .query(query)
        .set(await as())
        .expect(200)
    ).body as Match[];

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']! },
      { intakeWorker: ['intake'] },
      { productDefaults: true },
    )) as T;
    const by = t.users['intakeWorker']!.id;
    // 600 people with the target's family name and other given names (Avery0..), and 300 more
    // whose family name starts with the same three letters and sorts before the target's.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       SELECT gen_random_uuid(), $1, 'SYN-NS-' || n,
              CASE WHEN n <= 600 THEN 'Avery' || n ELSE 'Jordan' || n END,
              CASE WHEN n <= 600 THEN 'Synqtarget' ELSE 'Synqab' || n END,
              $2, $2
       FROM generate_series(1, 900) AS n`,
      [t.agencyId, by],
    );
    const add = async (givenName: string, familyName: string, birthDate: string) =>
      (
        await api()
          .post('/api/v1/persons')
          .set(await as())
          .send({ givenName, familyName, birthDate, duplicateReason: 'SYN test person' })
          .expect(201)
      ).body.id as string;
    target = await add('Ava', 'Synqtarget', '2018-04-04');
    // A different person whose family name sorts after every filler row.
    twin = await add('Jo', 'Synzzlast', '2019-05-05');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('finds the exact given and family name first, with 900 same-initial people', async () => {
    const rows = await search({ givenName: 'Ava', familyName: 'Synqtarget' });
    expect(rows[0]?.id).toBe(target);
    expect(rows.length).toBeLessThanOrEqual(10);
    // Case and spaces do not matter.
    const loose = await search({ givenName: ' ava ', familyName: 'SYNQTARGET' });
    expect(loose[0]?.id).toBe(target);
  });

  it('finds a family-name typo by the same given name', async () => {
    const rows = await search({ givenName: 'Ava', familyName: 'Synqtargte' });
    expect(rows.map((r) => r.id)).toContain(target);
  });

  it('finds a family name that sorts after the wide net', async () => {
    const rows = await search({ givenName: 'Jo', familyName: 'Synzzlast' });
    expect(rows[0]?.id).toBe(twin);
  });

  it('is deterministic: the same search returns the same people in the same order', async () => {
    const a = await search({ givenName: 'Avery', familyName: 'Synqtarget' });
    const b = await search({ givenName: 'Avery', familyName: 'Synqtarget' });
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(a.length).toBe(10);
  });

  it('a % or _ in the name is literal, not a wildcard', async () => {
    const rows = await search({ givenName: 'A_a', familyName: 'Syn%' });
    expect(rows.every((r) => r.score >= 50)).toBe(true);
  });
});
