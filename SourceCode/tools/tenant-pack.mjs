// Increment 262: reads a tenant pack (tenants/<pack>/pack.json and counties.json) and turns it into a
// plan: the organisation units (state, regions, counties with their codes, teams), the tenant's
// roles with their grants, and the synthetic staff with their home units. Pure: no database, no
// Keycloak; tools/seed-tenant-pack.mjs applies the plan, tools/tenant-pack.spec.mjs checks it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readPack(root, name) {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(name)) throw new Error(`Not a pack name: ${name}`);
  const dir = join(root, 'tenants', name);
  return {
    pack: JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')),
    counties: JSON.parse(readFileSync(join(dir, 'counties.json'), 'utf8')),
  };
}

/**
 * @param pack the pack.json content
 * @param geography the counties.json content
 * @param productRoles the product roles ({ id, name }[]) and their grants (ROLE_GRANTS)
 */
export function planPack({ pack, counties: geography }, productRoles, roleGrants) {
  const units = [];
  const unit = (key, parentKey, level, name, code = null) =>
    units.push({ key, parentKey, level, name, code });
  unit('state', null, 'state', geography.state.name, geography.state.fips);
  for (const r of pack.regions) unit(`region:${r.key}`, 'state', 'region', r.name);
  const regionOf = (c) => `region:${c.region ?? pack.regions[0].key}`;
  for (const c of geography.counties) unit(`county:${c.fips}`, regionOf(c), 'county', c.name, c.fips);

  const packRoles = new Map(pack.roles.map((r) => [r.key, r]));
  const roles = [
    ...productRoles
      .filter((r) => !packRoles.has(r.id))
      .map((r) => ({
        key: r.id,
        name: r.name,
        grants: roleGrants[r.id] ?? [['platform.session.read', 'read']],
      })),
    ...pack.roles.map((r) => {
      const grants = r.grants ?? roleGrants[r.grantsLike];
      if (!grants) throw new Error(`Role ${r.key}: no grants and no product role ${r.grantsLike}`);
      return { key: r.key, name: r.name, grants };
    }),
  ];

  const { staff } = pack;
  const users = [];
  const names = new Set();
  const nameAt = (g) => {
    const first = staff.firstNames[g % staff.firstNames.length];
    const last = staff.lastNames[(g * 7 + Math.floor(g / staff.firstNames.length)) % staff.lastNames.length];
    return `${first} ${last}`;
  };
  let g = 0;
  for (const county of staff.counties) {
    const c = geography.counties.find((x) => x.fips === county.fips);
    if (!c) throw new Error(`Staff county ${county.fips} is not in counties.json`);
    for (let n = 1; n <= staff.teamsPerCounty; n++)
      unit(`team:${c.fips}:${n}`, `county:${c.fips}`, 'unit', `${c.name} Team ${n}`);
    for (const spec of staff.perCounty) {
      if (spec.home === 'team' && spec.count > staff.teamsPerCounty)
        throw new Error(`${spec.role}: more people than teams`);
      for (let n = 1; n <= spec.count; n++) {
        let name = nameAt(g++);
        while (names.has(name)) name = nameAt(g++);
        names.add(name);
        users.push({
          username: `mo.${spec.login}.${county.slug}.${String(n).padStart(2, '0')}`,
          name,
          roles: [spec.role],
          county: c.name,
          unit: spec.home === 'team' ? `team:${c.fips}:${n}` : `county:${c.fips}`,
        });
      }
    }
  }
  for (const a of staff.administrators ?? [])
    users.push({ username: a.login, name: a.name, roles: [a.role], county: null, unit: a.home });
  for (const u of users)
    for (const r of u.roles)
      if (!roles.some((x) => x.key === r)) throw new Error(`${u.username}: unknown role ${r}`);
  const settings = Object.entries(pack.settings ?? {})
    .filter(([key]) => !key.startsWith('$'))
    .map(([key, values]) => ({ key, values }));
  const providers = planProviders(pack.providers, geography);
  return { agency: pack.agency, branding: pack.branding, settings, units, roles, users, providers };
}

/**
 * Increment 289: the pack's synthetic placement providers, one of each kind (perCounty) in each named
 * county, as provider read model rows: id SYN-<STATE>-PRV-<fips>-<nn>, the county's name (what the
 * Search Provider "Local department" and "Agency office" match), a fictitious address in the county's
 * city, the search attributes and, for family homes, two synthetic caregivers. None when the pack
 * names no providers.
 */
export function planProviders(spec, geography) {
  if (!spec) return [];
  const state = spec.state;
  if (!/^[A-Z]{2}$/.test(state ?? '')) throw new Error('providers.state: the two-letter state code');
  const providers = [];
  const ids = new Set();
  for (const place of spec.counties) {
    const county = geography.counties.find((c) => c.fips === place.fips);
    if (!county) throw new Error(`Provider county ${place.fips} is not in counties.json`);
    const short = county.name;
    spec.perCounty.forEach((kind, i) => {
      const nn = String(i + 1).padStart(2, '0');
      const externalId = `SYN-${state}-PRV-${place.fips}-${nn}`;
      if (ids.has(externalId)) throw new Error(`Duplicate provider ${externalId}`);
      ids.add(externalId);
      const n = providers.length + 1;
      providers.push({
        externalId,
        name: `SYN ${short} ${kind.label}`,
        type: kind.type,
        licenceStatus: kind.licence,
        capacity: kind.capacity,
        county: county.name,
        address: `${100 + n} SYN Provider Way, ${place.city}, ${state} ${place.zip}`,
        phone: `555-010-${String(200 + n).padStart(4, '0')}`,
        organizationName:
          kind.sector === 'public' ? `SYN ${short} Resource Family Program` : 'SYN Family Services Agency',
        primaryWorker: 'SYN Licensing Co-ordinator',
        programName: `SYN ${kind.label} Program`,
        preferred: Boolean(kind.preferred),
        category: kind.category,
        searchAttributes: {
          sector: kind.sector,
          agencyOffice: county.name,
          zip: place.zip,
          youngestAge: kind.ages[0],
          oldestAge: kind.ages[1],
          placementStructures: kind.structures ?? [],
          childCharacteristics: kind.characteristics ?? [],
          bundledServices: kind.bundled ?? [],
        },
        members: kind.household
          ? [
              [1, 'SYN Caregiver A', 'f', '1979-03-03'],
              [2, 'SYN Caregiver B', 'm', '1977-07-07'],
            ].map(([position, givenName, sex, birthDate]) => ({
              externalId: `SYN-${state}-PM-${place.fips}-${nn}-${position}`,
              position,
              givenName,
              familyName: `SYN Home ${place.fips}-${nn}`,
              sex,
              birthDate,
              ssn: `SYN${place.fips.slice(-3)}${nn}${position}`,
            }))
          : [],
      });
    });
  }
  return providers;
}

/**
 * Missouri RFP: a settings table (a decision table with a `setting` input and a `value` output,
 * e.g. ui.layout) with the pack's values in place of the product's. Every named setting must be a
 * rule of the table; everything else stays as the product ships it. A value that is an object sets
 * those outputs of the rule instead (any decision table, e.g. casework.office-hours
 * `{ "other": { "officeHours": true } }`); every key must be one of the table's outputs.
 */
export function withSettings(table, values) {
  const ids = new Set(table.rules.map((r) => r.id));
  for (const id of Object.keys(values))
    if (!ids.has(id)) throw new Error(`${table.key} has no setting ${id}`);
  const outputs = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  for (const v of Object.values(values))
    if (outputs(v))
      for (const k of Object.keys(v))
        if (!(table.outputs ?? []).includes(k)) throw new Error(`${table.key} has no output ${k}`);
  return {
    ...table,
    rules: table.rules.map((r) => {
      if (!(r.id in values)) return r;
      const v = values[r.id];
      return { ...r, then: outputs(v) ? { ...r.then, ...v } : { ...r.then, value: v } };
    }),
  };
}
