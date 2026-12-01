// Increment 262: checks the Missouri tenant pack's plan without a database (node --test).
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { planPack, readPack, withSettings } from './tenant-pack.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const model = JSON.parse(readFileSync(join(root, 'docs/inputs/phase4/src/data/model2.json'), 'utf8'));
const { ROLE_GRANTS, PRODUCT_DEFAULTS } = await import(
  pathToFileURL(join(root, 'packages/model/dist/index.js')).href
);
const UI_LAYOUT = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'ui.layout');
const plan = planPack(readPack(root, 'missouri'), model.roles, ROLE_GRANTS);
const counties = plan.units.filter((u) => u.level === 'county');

test('115 county units: 114 counties and St. Louis City, Census FIPS 29001 to 29229 and 29510', () => {
  assert.equal(counties.length, 115);
  const codes = counties.map((c) => c.code);
  assert.equal(new Set(codes).size, 115);
  assert.ok(codes.every((c) => /^29\d{3}$/.test(c)));
  assert.equal(counties[0].code, '29001');
  assert.equal(counties[0].name, 'Adair County');
  assert.deepEqual(
    counties.filter((c) => ['29229', '29510', '29186', '29189'].includes(c.code)).map((c) => c.name),
    ['Ste. Genevieve County', 'St. Louis County', 'Wright County', 'St. Louis City'],
  );
  // Odd codes 001 to 229 except 191 and 193 (no such counties), plus 186 and 510.
  const expected = [];
  for (let n = 1; n <= 229; n += 2) if (n !== 191 && n !== 193) expected.push(n);
  expected.push(186, 510);
  assert.deepEqual(
    codes.map((c) => Number(c.slice(2))).sort((a, b) => a - b),
    expected.sort((a, b) => a - b),
  );
});

test('every county sits under the one placeholder region, under the state Missouri', () => {
  const state = plan.units.find((u) => u.level === 'state');
  assert.deepEqual([state.name, state.code], ['Missouri', '29']);
  const regions = plan.units.filter((u) => u.level === 'region');
  assert.equal(regions.length, 1);
  assert.ok(counties.every((c) => c.parentKey === regions[0].key));
});

test('85 county staff: 5 intake, 5 case workers, 5 supervisors, 2 appeal coordinators in each of 5 counties', () => {
  const staff = plan.users.filter((u) => u.county);
  assert.equal(staff.length, 85);
  for (const county of [
    'Jackson County',
    'St. Louis County',
    'St. Louis City',
    'Greene County',
    'Boone County',
  ]) {
    const here = staff.filter((u) => u.county === county);
    const count = (role) => here.filter((u) => u.roles.includes(role)).length;
    assert.deepEqual(
      [count('intake'), count('caseworker'), count('casesup'), count('appeal-coordinator')],
      [5, 5, 5, 2],
      county,
    );
  }
  assert.equal(new Set(plan.users.map((u) => u.username)).size, plan.users.length);
  assert.equal(new Set(plan.users.map((u) => u.name)).size, plan.users.length);
  assert.ok(plan.users.some((u) => u.username === 'mo.intake.jackson.01'));
  assert.ok(
    staff.every((u) => /^mo\.(intake|caseworker|supervisor|appeal)\.[a-z-]+\.0[1-5]$/.test(u.username)),
  );
});

test('each worker shares a team with a supervisor of the same county', () => {
  const workers = plan.users.filter((u) => u.roles.includes('intake') || u.roles.includes('caseworker'));
  for (const w of workers) {
    const sup = plan.users.find((u) => u.roles.includes('casesup') && u.unit === w.unit);
    assert.ok(sup, `${w.username} has no supervisor`);
    assert.equal(sup.county, w.county);
  }
});

test('the appeal coordinator has exactly the appeal worker permissions', () => {
  const role = plan.roles.find((r) => r.key === 'appeal-coordinator');
  assert.deepEqual(role.grants, ROLE_GRANTS['appeal']);
});

test('the Missouri pack makes the Missouri theme the agency default, every other setting as shipped', () => {
  const layout = plan.settings.find((s) => s.key === 'ui.layout');
  assert.deepEqual(layout.values, { 'default-theme': 'missouri' });
  const next = withSettings(UI_LAYOUT, layout.values);
  const value = (t, id) => t.rules.find((r) => r.id === id).then.value;
  assert.equal(value(UI_LAYOUT, 'default-theme'), '');
  assert.equal(value(next, 'default-theme'), 'missouri');
  for (const r of UI_LAYOUT.rules.filter((x) => x.id !== 'default-theme'))
    assert.deepEqual(value(next, r.id), value(UI_LAYOUT, r.id), r.id);
  assert.throws(() => withSettings(UI_LAYOUT, { 'no-such-setting': 'x' }), /no setting no-such-setting/);
});

test('Missouri works every day and hour: no after-hours limit on approvals', () => {
  const table = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.office-hours');
  assert.ok(table, 'casework.office-hours');
  const setting = plan.settings.find((s) => s.key === 'casework.office-hours');
  const next = withSettings(table, setting.values);
  // The product default keeps office hours (weekdays 08:00-16:59); the agency version has none.
  assert.equal(table.rules.find((r) => r.id === 'other').then.officeHours, false);
  for (const r of next.rules) assert.equal(r.then.officeHours, true, r.id);
  assert.equal(
    next.rules.some((r) => 'value' in r.then),
    false,
  );
  assert.throws(() => withSettings(table, { other: { nope: true } }), /no output nope/);
});

// Increment 289: synthetic placement providers so the placement flow can be validated on Missouri.
const codes = (key) => {
  const table = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key);
  assert.ok(table, `code table ${key}`);
  return new Set(table.values.map((v) => v.key));
};

test('every kind of placement provider in each of the 5 staffed counties: 30 providers', () => {
  assert.equal(plan.providers.length, 30);
  const staffed = new Set(
    counties.filter((c) => plan.users.some((u) => u.county === c.name)).map((c) => c.name),
  );
  assert.equal(staffed.size, 5);
  const types = [...codes('provider-type')].sort();
  for (const county of staffed) {
    const here = plan.providers.filter((p) => p.county === county);
    assert.deepEqual([...new Set(here.map((p) => p.type))].sort(), types, county);
    assert.ok(
      here.some((p) => p.licenceStatus === 'licensed' && p.capacity > 0),
      county,
    );
    assert.ok(
      here.every((p) => p.searchAttributes.agencyOffice === county),
      county,
    );
  }
});

test('the providers use product code values only', () => {
  const tables = {
    type: codes('provider-type'),
    licenceStatus: codes('licence-status'),
    category: codes('placement-provider-category'),
  };
  const sector = codes('provider-sector');
  const structure = codes('placement-structure');
  const characteristic = codes('placement-child-characteristic');
  const bundled = codes('bundled-placement-service');
  for (const p of plan.providers) {
    for (const [field, values] of Object.entries(tables))
      assert.ok(values.has(p[field]), `${p.externalId} ${field}`);
    const a = p.searchAttributes;
    assert.ok(sector.has(a.sector), p.externalId);
    assert.ok(
      a.placementStructures.length && a.placementStructures.every((s) => structure.has(s)),
      p.externalId,
    );
    assert.ok(
      a.childCharacteristics.every((c) => characteristic.has(c)),
      p.externalId,
    );
    assert.ok(
      a.bundledServices.every((b) => bundled.has(b)),
      p.externalId,
    );
    assert.ok(a.youngestAge <= a.oldestAge, p.externalId);
  }
});

test('the providers are synthetic, with unique ids, and family homes have two caregivers', () => {
  const ids = plan.providers.map((p) => p.externalId);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of plan.providers) {
    assert.match(p.externalId, /^SYN-MO-PRV-29\d{3}-0[1-6]$/);
    assert.match(p.name, /^SYN /);
    assert.match(p.address, /^\d+ SYN Provider Way, .+, MO \d{5}$/);
    assert.match(p.phone, /^555-010-0\d{3}$/);
    const family = p.type === 'foster-home' || p.type === 'kin-home';
    assert.equal(p.members.length, family ? 2 : 0, p.externalId);
    for (const m of p.members) {
      assert.match(m.givenName, /^SYN /);
      assert.match(m.ssn, /^SYN\d{6}$/);
    }
  }
});
