import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 6: the people of a case on the device (MOB-BRF-03,
 * MOB-SUM-02, MOB-SUM-04). Addresses, phones and photos come from the case's person cards, under
 * their rules; health alerts (allergies, medications, diagnoses) only for a user who may read
 * health, and each case that carries them is audited as a sensitive read when it is sent.
 * Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

interface HeldPerson {
  personId: string;
  addresses: { line: string; confidential: boolean; current: boolean }[];
  phones: { number: string; kind: string | null }[];
  photoDocumentId: string | null;
  alerts: { kind: string; label: string; detail: string | null }[];
}

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 6: the people of a case', () => {
  const w = mobileWorld();
  const { s, api, phone, briefcase } = w;
  let t: MobileTenant;
  const sql = (text: string, params: unknown[] = []) => tenantQuery(t.pool, t.agencyId, text, params);
  const personOf = (b: { cases: { id: string; people: HeldPerson[] }[] }, personId: string | undefined) =>
    b.cases.find((c) => c.id === s['investigation'])!.people.find((p) => p.personId === personId)!;
  const sensitiveReads = async () =>
    (
      await tenantQuery<{ n: number }>(
        t.pool,
        t.agencyId,
        `select count(*)::int as n from audit.audit_event
          where action = 'person.sensitive-viewed' and after->>'purpose' = 'mobile-briefcase'`,
      )
    )[0]!.n;

  beforeAll(async () => {
    t = await w.start();
    await w.register();
    const by = t.users['caseworker']!.id;
    await sql(
      `INSERT INTO person.person_address (id, agency_id, person_id, type, line1, city, state, postal_code,
         is_current, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'home', '12 SYN Oak Street', 'Springfield', 'MO', '65801', true, $3, $3)`,
      [t.agencyId, s['parent'], by],
    );
    await sql(
      `INSERT INTO person.contact_method (id, agency_id, person_id, type, value, preferred, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'mobile', '555-0100', true, $3, $3),
              (gen_random_uuid(), $1, $2, 'email', 'syn.parent@example.test', false, $3, $3)`,
      [t.agencyId, s['parent'], by],
    );
    await sql(
      `INSERT INTO person.health_record (id, agency_id, person_id, type, description, from_on, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'allergy', 'SYN peanut allergy', current_date - 30, $3, $3),
              (gen_random_uuid(), $1, $2, 'medication', 'SYN inhaler', current_date - 20, $3, $3),
              (gen_random_uuid(), $1, $2, 'insurance', 'SYN health plan', current_date - 10, $3, $3)`,
      [t.agencyId, s['child'], by],
    );
  });

  afterAll(async () => {
    await w.close();
  });

  it('sends the person card address and phones, and health alerts to a user who may read health', async () => {
    const b = await briefcase();
    const parent = personOf(b, s['parent']);
    expect(parent.addresses).toEqual([
      {
        line: expect.stringContaining('12 SYN Oak Street'),
        city: null,
        state: null,
        postalCode: null,
        confidential: false,
        current: true,
      },
    ]);
    // Phones only, not the e-mail address.
    expect(parent.phones).toEqual([{ number: '555-0100', kind: 'mobile' }]);
    expect(parent.photoDocumentId).toBeNull();
    const child = personOf(b, s['child']);
    expect(child.alerts.filter((a) => a.kind === 'health')).toEqual([
      { kind: 'health', label: 'Allergy', detail: 'SYN peanut allergy', personId: s['child'] },
      { kind: 'health', label: 'Medication', detail: 'SYN inhaler', personId: s['child'] },
    ]);
    // Sending the case that carries them is audited as a sensitive read of the child, once.
    expect(await sensitiveReads()).toBe(1);
  });

  it('audits health again only when the case is sent again, not on every sync', async () => {
    const before = await sensitiveReads();
    const b = await briefcase();
    expect(await sensitiveReads()).toBe(before + 1);
    const held = b.cases.map((c: { kind: string; id: string; version: number }) => ({
      kind: c.kind,
      id: c.id,
      version: c.version,
    }));
    const changes = await api()
      .post('/api/v1/mobile/changes')
      .set(await phone())
      .send({ held: { cases: held, contacts: [], referenceData: [] } })
      .expect(200);
    expect(changes.body.cases).toEqual([]);
    expect(await sensitiveReads()).toBe(before + 1);
  });
});
