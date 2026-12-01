// Shared helpers of tools/seed-scenarios-dev.mjs: the local-only guard, sign-in, API calls, the
// tenant database connection, change packages, people and the intake path. Local dev stack only.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(root, 'db/package.json'));
const pg = require('pg');

const env = Object.fromEntries(
  readFileSync(join(root, '.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
for (const k of ['DATABASE_URL', 'TENANT_AGENCY_ID', 'DEV_USER_PASSWORD'])
  if (!env[k]) throw new Error(`${k} is missing in .env`);
const LOCAL = /^(localhost|127\.0\.0\.1)$/;
if (!LOCAL.test(new URL(env.DATABASE_URL).hostname))
  throw new Error('seed-scenarios-dev only targets a local database');
const API = process.env.SCN_API_URL || 'http://localhost:3000';
const KC = process.env.SCN_KEYCLOAK_URL || 'http://localhost:8080';
for (const u of [API, KC])
  if (!/^http:$/.test(new URL(u).protocol) || !LOCAL.test(new URL(u).hostname))
    throw new Error(`seed-scenarios-dev only targets a local stack (${u})`);
const SUFFIX = process.env.SCN_SUFFIX ?? '';
if (!/^[A-Za-z]*$/.test(SUFFIX)) throw new Error('SCN_SUFFIX takes letters only');
const AGENCY = env.TENANT_AGENCY_ID;

const { ADOPTION_DISCLOSURE_V2, EXPUNGED_RETAINED_TYPES, IVE_SETTINGS } = await import(
  pathToFileURL(join(root, 'packages/model/dist/index.js')).href
);

// ---------------------------------------------------------------------------------------------
// Time (the tenant's calendar is America/Chicago)
const DAY = 86_400_000;
const chicago = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
const today = () => chicago(new Date());
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const dateAgo = (days) => chicago(new Date(Date.now() - days * DAY));
/** Noon Chicago (17:00Z) of a YYYY-MM-DD day, as an instant. */
const noon = (day) => `${day}T17:00:00.000Z`;
/** The first of the month after the month of `day` (YYYY-MM-DD). */
const nextMonthFirst = (day) => {
  const [y, m] = day.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
};

// ---------------------------------------------------------------------------------------------
// Sign-in: the web client's authorization-code flow with PKCE, as the browser does it.
const tokens = new Map();
async function token(username) {
  const cached = tokens.get(username);
  if (cached && cached.until > Date.now()) return cached.value;
  const oidc = `${KC}/realms/ccwis/protocol/openid-connect`;
  const redirect = 'http://localhost:4200/';
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    client_id: 'ccwis-web',
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: randomBytes(8).toString('hex'),
  });
  const page = await fetch(`${oidc}/auth?${q}`, { redirect: 'manual' });
  const cookie = page.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const action = /<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/
    .exec(await page.text())?.[1]
    ?.replaceAll('&amp;', '&');
  if (!action) throw new Error(`Keycloak sign-in page not found for ${username}`);
  const login = await fetch(action, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password: env.DEV_USER_PASSWORD, credentialId: '' }),
  });
  const code = new URL(login.headers.get('location') || 'http://invalid/').searchParams.get('code');
  if (!code) throw new Error(`Sign-in failed for ${username} (${login.status}); run tools/seed-dev.mjs`);
  const res = await fetch(`${oidc}/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: 'ccwis-web',
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed for ${username}: ${res.status}`);
  const body = await res.json();
  tokens.set(username, { value: body.access_token, until: Date.now() + (body.expires_in - 30) * 1000 });
  return body.access_token;
}

// ---------------------------------------------------------------------------------------------
// API
async function call(user, method, path, body, { ifMatch, expect } = {}) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${await token(user)}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(ifMatch === undefined ? {} : { 'if-match': String(ifMatch) }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  const ok = expect ? res.status === expect : res.ok;
  if (!ok) {
    const detail = JSON.stringify(data?.details?.length ? data.details : (data?.message ?? data)).slice(
      0,
      600,
    );
    throw new Error(`${user} ${method} ${path}: ${res.status} ${data?.code ?? ''} ${detail}`);
  }
  return data;
}
const get = (user, path) => call(user, 'GET', path);
const post = (user, path, body = {}, o) => call(user, 'POST', path, body, o);
const put = (user, path, body, ifMatch) => call(user, 'PUT', path, body, { ifMatch });
const patch = (user, path, body, ifMatch) => call(user, 'PATCH', path, body, { ifMatch });

const userIds = {};
async function userId(user) {
  userIds[user] ??= (await get(user, '/platform/session')).userId;
  return userIds[user];
}

/**
 * Decides the pending approval of `kind` whose link names one of `ids`, as the first of `users`
 * that has it in the Approvals list.
 */
async function approve(users, kind, ids, note = 'SYN SCN review note') {
  for (const user of users) {
    const list = await get(user, '/work/approvals');
    const item = list.find((a) => a.kind === kind && ids.some((id) => id && a.link?.includes(id)));
    if (!item) continue;
    await post(
      user,
      `/work/approvals/${item.id}/decide`,
      { decision: 'approve', note },
      { ifMatch: item.version },
    );
    return user;
  }
  throw new Error(`No pending ${kind} approval for ${ids.join(', ')} (looked as ${users.join(', ')})`);
}

// ---------------------------------------------------------------------------------------------
// Database: read-only lookups, and the one backdate (allegation retention dates). Writes go
// through ccwis_app with the tenant set, so RLS and the row audit apply.
const db = new pg.Client({ connectionString: env.DATABASE_URL });
await db.connect();
async function tenant(sql, params = []) {
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL ROLE ccwis_app');
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [AGENCY]);
    const { rows } = await db.query(sql, params);
    await db.query('COMMIT');
    return rows;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
/**
 * The scenario's child when the scenario finished before: a person of that name that `done` (SQL
 * on `$1`, the person id) finds. A run that stopped half-way leaves people without it; the next run
 * builds the scenario again with new person records.
 */
async function finishedChild(givenName, familyName, done) {
  const people = await tenant(
    `SELECT id FROM person.person WHERE given_name = $1 AND family_name = $2 AND deleted_at IS NULL
      ORDER BY created_at`,
    [givenName, familyName],
  );
  for (const { id } of people) if ((await tenant(done, [id])).length) return id;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Configuration through change packages (an agency's own version of a decision table).
async function currentTable(key) {
  const [row] = await tenant(
    `SELECT v.payload FROM config.configuration_version v
       JOIN config.configuration_object o ON o.id = v.object_id
      WHERE o.agency_id = $1 AND o.key = $2 AND v.status = 'effective'
      ORDER BY v.effective_from DESC, v.version_no DESC LIMIT 1`,
    [AGENCY, key],
  );
  return row?.payload ?? null;
}

async function changeTable(key, title, payload) {
  const pkg = (await post('syn.admin1', '/config/change-packages', { title })).id;
  let version = (
    await post('syn.admin1', `/config/change-packages/${pkg}/versions`, { type: 'rule', key, payload })
  ).version;
  for (const [who, action] of [
    ['syn.admin1', 'submit'],
    ['syn.admin2', 'approve'],
    ['syn.admin1', 'promote'],
  ])
    version = (
      await post(
        who,
        `/config/change-packages/${pkg}/transitions/${action}`,
        action === 'approve' ? { note: 'SYN SCN dev scenario setting' } : {},
        { ifMatch: version },
      )
    ).version;
  return pkg;
}

/** IVE-FC-79: IV-E foster care extended to 21 (ive.settings `extension-age`), for this dev tenant. */
async function extensionAge21() {
  const current = (await currentTable('ive.settings')) ?? IVE_SETTINGS;
  const rule = current.rules.find((r) => r.id === 'extension-age');
  if (Number(rule?.then?.value) === 21) return 'already 21';
  const payload = {
    ...current,
    version: Number(current.version) + 1,
    rules: current.rules.map((r) => (r.id === 'extension-age' ? { ...r, then: { value: 21 } } : r)),
  };
  const pkg = await changeTable('ive.settings', 'SYN SCN: IV-E foster care extended to 21', payload);
  return `set to 21 by change package ${pkg}`;
}

/** APX-23: the agency keeps sexual abuse allegations visible to special users after expungement. */
async function retainSexualAbuse() {
  const current = (await currentTable('cps-ir.expunged-retained-types')) ?? EXPUNGED_RETAINED_TYPES;
  if (current.rules.some((r) => r.id === 'sexual-abuse')) return 'already keeps sexual abuse';
  const payload = {
    ...current,
    version: Number(current.version) + 1,
    rules: [
      { id: 'sexual-abuse', when: [{ eq: 'sexual-abuse' }], then: { retained: true } },
      ...current.rules,
    ],
  };
  const pkg = await changeTable(
    'cps-ir.expunged-retained-types',
    'SYN SCN: keep sexual abuse allegations after expungement',
    payload,
  );
  return `sexual abuse kept, change package ${pkg}`;
}

// ---------------------------------------------------------------------------------------------
// People
// A rerun after a half-way stop meets the earlier, unused records of the same people.
const person = (givenName, familyName, birthDate, profile) =>
  post('syn.intake', '/persons', {
    givenName,
    familyName,
    birthDate,
    duplicateReason: 'SYN SCN scenario rebuilt after an interrupted run',
    ...(profile ? { profile } : {}),
  }).then((p) => p.id);

/** A child the IV-E criteria can read as a US citizen (profile field, increment 170). */
async function citizenChild(givenName, familyName, birthDate) {
  // A profile saved with the person needs the fields person.profile-rules requires for a child.
  return person(givenName, familyName, birthDate, {
    birthDate,
    usCitizen: 'yes',
    sex: 'f',
    races: ['white'],
    ethnicity: 'not-hispanic',
    priorAdoption: 'no',
    priorGuardianship: 'no',
    icwaInquiry: 'no',
    icwaUnderDefinition: 'no',
    maritalStatus: 'single',
    workerSafety: Object.fromEntries(
      ['danger-to-self', 'mentally-impaired', 'danger-to-worker', 'mental-illness-signs'].map((k) => [
        k,
        { answer: 'no', reason: 'SYN SCN: none observed' },
      ]),
    ),
  });
}

// ---------------------------------------------------------------------------------------------
// Intake → investigation
const noteFields = (occurredAt, subjects) => ({
  occurredAt,
  locationCode: 'child-residence',
  endedAt: new Date(Date.parse(occurredAt) + 30 * 60_000).toISOString(),
  direction: 'initiated',
  completed: true,
  subjectPersonIds: subjects,
});

/** SDM answers with the mandatory questions answered "no" (increment 85). */
const SDM_NO = {
  providerInvolved: 'no',
  childFatality: 'no',
  traffickingConcern: 'no',
  workerRequest: 'agree',
};

/**
 * A submitted report with the people (roles) and allegations [victim, maltreator, type], the history
 * clearance and the SDM screening tool (`sdm` items that recommend an investigation); screened in.
 */
async function screenedIn(people, allegations, narrative, sdm) {
  const report = (await post('syn.intake', '/intake/reports', { channel: 'phone' })).id;
  for (const [personId, roles] of people)
    await post('syn.intake', `/intake/reports/${report}/participants`, {
      personRole: 'in-household',
      personId,
      roles,
    });
  const draft = await get('syn.intake', `/intake/reports/${report}`);
  const part = (id) => draft.participants.find((p) => p.personId === id).id;
  await patch(
    'syn.intake',
    `/intake/reports/${report}`,
    {
      incidentLocation: 'SYN SCN family home',
      incidentDate: dateAgo(3),
      reporterName: 'SYN SCN Reporter',
      reporterRole: 'friend-neighbor',
      narrative,
      historyClearanceInfo: 'SYN SCN: no prior CPS history found.',
    },
    draft.version,
  );
  for (const [victim, maltreator, type] of allegations)
    await post('syn.intake', `/intake/reports/${report}/allegations`, {
      victimParticipantId: part(victim),
      maltreatorParticipantId: part(maltreator),
      type,
    });
  await put(
    'syn.intake',
    `/intake/reports/${report}/sdm`,
    { answers: { ...SDM_NO, ...sdm } },
    (await get('syn.intake', `/intake/reports/${report}`)).version,
  );
  const submitted = await get('syn.intake', `/intake/reports/${report}`);
  await post(
    'syn.intake',
    `/intake/reports/${report}/transitions/submit`,
    { supervisorId: await userId('syn.supervisor') },
    { ifMatch: submitted.version },
  );
  const pending = await get('syn.supervisor', `/intake/reports/${report}`);
  const decided = await post(
    'syn.supervisor',
    `/intake/reports/${report}/decision`,
    { decision: 'screen-in', workerId: await userId('syn.caseworker'), pathway: 'ir' },
    { ifMatch: pending.version },
  );
  return { report, investigationId: decided.investigationId };
}

const inv = (id) => `/investigation/cases/${id}`;

export {
  AGENCY,
  ADOPTION_DISCLOSURE_V2,
  SUFFIX,
  ago,
  approve,
  citizenChild,
  dateAgo,
  db,
  extensionAge21,
  finishedChild,
  get,
  inv,
  nextMonthFirst,
  chicago,
  noon,
  noteFields,
  patch,
  person,
  post,
  put,
  retainSexualAbuse,
  screenedIn,
  SDM_NO,
  tenant,
  today,
  userId,
};
