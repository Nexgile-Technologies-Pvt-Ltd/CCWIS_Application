import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 6: the people of a case on the device (MOB-BRF-03,
 * MOB-SUM-02, MOB-SUM-04). Addresses, phones and photos come from the case's person cards, under
 * their rules; health alerts (allergies, medications, diagnoses) only for a user who may read
 * health, and each case that carries them is audited as a sensitive read when it is sent. C19: where
 * the addresses are (MOB-GEO-02, MOB-GEO-03), from the address provider (stubbed here: no address
 * leaves the test), and the map of the homes. Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

interface HeldPerson {
  personId: string;
  addresses: {
    line: string;
    confidential: boolean;
    current: boolean;
    latitude: number | null;
    longitude: number | null;
  }[];
  phones: { number: string; kind: string | null }[];
  photoDocumentId: string | null;
  alerts: { kind: string; label: string; detail: string | null }[];
}

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 6: the people of a case', () => {
  const w = mobileWorld({ GEOAPIFY_API_KEY: 'SYN-KEY', ADDRESS_GEOCODING: 'true' });
  /** What the stubbed provider was asked: geocoding texts and map markers. */
  const asked: string[] = [];
  const realFetch = globalThis.fetch;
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

  const coordinatesOf = async () =>
    (
      await sql(
        `SELECT line1, latitude, longitude, geocoded_address FROM person.person_address
          WHERE person_id = $1 AND is_current`,
        [s['parent']],
      )
    )[0] as {
      line1: string;
      latitude: number | null;
      longitude: number | null;
      geocoded_address: string | null;
    };
  const until = async (ok: () => Promise<boolean>) => {
    for (let i = 0; i < 50 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 100));
  };
  /** C19: the background lookup of the parent's address has settled (a later briefcase has no new coordinates). */
  const looked = () => until(async () => (await coordinatesOf()).geocoded_address !== null);

  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.host === 'api.geoapify.com') {
        asked.push(url.searchParams.get('text') ?? '');
        const results = /Oak Street/.test(url.searchParams.get('text') ?? '')
          ? [{ lat: 37.2, lon: -93.29, result_type: 'building', rank: { confidence: 0.95 } }]
          : [];
        return new Response(JSON.stringify({ results }), { headers: { 'content-type': 'application/json' } });
      }
      if (url.host === 'maps.geoapify.com') {
        asked.push(url.searchParams.get('marker') ?? '');
        return new Response(Buffer.from('SYN-PNG'), { headers: { 'content-type': 'image/png' } });
      }
      return realFetch(input, init);
    });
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
    vi.restoreAllMocks();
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
        // C19: looked up after this answer, in the background (the last test).
        latitude: null,
        longitude: null,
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
    // C19: coordinates found in the background change the case once; let that happen first.
    await looked();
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

  it('C19: an address is looked up once, a confidential one never; a changed address again; the map of the homes', async () => {
    // The child's current address is confidential: it is never sent to the provider.
    await sql(
      `INSERT INTO person.person_address (id, agency_id, person_id, type, line1, city, state, postal_code,
         is_current, confidential, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'home', '9 SYN Hidden Lane', 'Springfield', 'MO', '65802', true, true, $3, $3)`,
      [t.agencyId, s['child'], t.users['caseworker']!.id],
    );
    await briefcase();
    await until(async () => (await coordinatesOf()).latitude !== null);
    expect(await coordinatesOf()).toMatchObject({ latitude: 37.2, longitude: -93.29 });
    const parent = personOf(await briefcase(), s['parent']);
    expect(parent.addresses[0]).toMatchObject({ latitude: 37.2, longitude: -93.29 });
    const child = personOf(await briefcase(), s['child']);
    expect(child.addresses).toEqual([
      expect.objectContaining({ confidential: true, latitude: null, longitude: null }),
    ]);
    expect(asked.some((a) => a.includes('Hidden Lane'))).toBe(false);
    expect(asked.filter((a) => a.includes('Oak Street'))).toHaveLength(1);

    // The address changes: the old coordinates no longer apply, and it is looked up again.
    await sql(
      `UPDATE person.person_address SET line1 = '14 SYN Oak Street' WHERE person_id = $1 AND is_current`,
      [s['parent']],
    );
    expect(personOf(await briefcase(), s['parent']).addresses[0]).toMatchObject({ latitude: null });
    await until(async () => (await coordinatesOf()).geocoded_address?.startsWith('14 SYN') ?? false);
    expect(asked.filter((a) => a.includes('Oak Street'))).toHaveLength(2);

    // The map: the device's pins, drawn by the provider; the key never reaches the device.
    const map = await api()
      .post('/api/v1/mobile/map')
      .set(await phone())
      .send({ width: 600, height: 400, pins: [{ latitude: 37.2, longitude: -93.29, label: '1' }] })
      .expect(200);
    expect(map.body).toMatchObject({
      available: true,
      contentType: 'image/png',
      attribution: expect.stringContaining('OpenStreetMap'),
    });
    expect(Buffer.from(map.body.base64, 'base64').toString()).toBe('SYN-PNG');
    expect(asked.at(-1)).toContain('lonlat:-93.29,37.2');
    expect(JSON.stringify(map.body)).not.toContain('SYN-KEY');
  });
});
