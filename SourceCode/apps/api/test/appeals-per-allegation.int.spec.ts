import { ROLE_GRANTS } from '@ccwis/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppealCase as Built, appealFlow } from './appeals-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 172 (CJAMS CPS-IR "Appeal and Expungement"; S3-IR rows 60–71; SuperUserExpungement
 * TC001–TC002): appeals, finalization and court-ordered expungement per alleged maltreator and
 * allegation; retention per maltreator; partial expungement; expunged records only for holders of
 * `investigation.expunged.read`. Synthetic data only; retention dates are moved into the past.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const EXPUNGED_READ = 'investigation.expunged.read';

describe.skipIf(!url)('Appeals and expungement per allegation (increment 172)', () => {
  let t: T;
  const { as, api, caseUrl, completedCase } = appealFlow(
    () => t,
    () => new Date().toISOString(),
  );
  const view = async (id: string, user = 'supervisor') =>
    (
      await api()
        .get(caseUrl(id))
        .set(await as(user))
        .expect(200)
    ).body;

  const backdate = (c: Built, keys: readonly string[]) =>
    tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE investigation.allegation_finding SET expungement_eligible_on = '2000-01-01'
        WHERE investigation_id = $1 AND allegation_id = ANY($2::uuid[])`,
      [c.id, keys.map((k) => c.allegations[k])],
    );

  const cases: Record<string, Built> = {};

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        appeal: ROLE_GRANTS['appeal']!,
        special: [...ROLE_GRANTS['appeal']!, [EXPUNGED_READ, 'use']],
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        appealWorker: ['appeal'],
        otherAppeal: ['appeal'],
        specialUser: ['special'],
      },
      { productDefaults: true },
    )) as T;
    cases['partial'] = await completedCase('Partialton', {
      'm1-sexual': 'ruled-out',
      'm1-physical': 'ruled-out',
      'm2-sexual': 'ruled-out',
      'm2-physical': 'indicated',
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('retention runs per maltreator: each allegation keeps its maltreator’s longest period (TC002)', async () => {
    const c = cases['partial']!;
    const v = await view(c.id);
    const year = Number(v.report.receivedAt.slice(0, 4));
    const on = (key: string) =>
      Number(
        v.appeals.rows
          .find((r: { allegationId: string }) => r.allegationId === c.allegations[key])
          .expungementEligibleOn.slice(0, 4),
      ) - year;
    expect([on('m1-sexual'), on('m1-physical'), on('m2-sexual'), on('m2-physical')]).toEqual([2, 2, 25, 25]);
    expect(Number(v.expungementEligibleOn.slice(0, 4)) - year).toBe(25);
  });

  it('a partial expungement hides the expired maltreator’s allegations and role from regular users', async () => {
    const c = cases['partial']!;
    await backdate(c, ['m1-sexual', 'm1-physical']);
    const review = await api()
      .get('/api/v1/investigation/expungement-review')
      .set(await as('appealWorker'))
      .expect(200);
    const listed = review.body.find((r: { id: string }) => r.id === c.id);
    expect(listed).toMatchObject({ state: 'due', partial: true });
    // Increment 191 (APX-21): the date that made the record due, and each maltreator's own date.
    expect(listed.dueOn).toBe('2000-01-01');
    expect(listed.eligibleOn).not.toBe('2000-01-01');
    const byPerson = new Map(
      listed.maltreators.map((m: { personId: string; retentionOn: string; due: boolean }) => [m.personId, m]),
    );
    expect(byPerson.get(c.m1)).toMatchObject({ retentionOn: '2000-01-01', due: true });
    expect(byPerson.get(c.m2)).toMatchObject({ retentionOn: listed.eligibleOn, due: false });
    const page = await view(c.id, 'appealWorker');
    expect(page.retention).toMatchObject({ dueOn: '2000-01-01', partial: true });
    await api()
      .post(`${caseUrl(c.id)}/transitions/expunge-retention`)
      .set(await as('appealWorker'))
      .send({ note: 'SYN retention review: first maltreator expired' })
      .expect(201);
    const v = await view(c.id);
    expect(v.status).toBe('completed');
    expect(v.allegations.map((a: { id: string }) => a.id).sort()).toEqual(
      [c.allegations['m2-sexual'], c.allegations['m2-physical']].sort(),
    );
    const roles = (p: string) => v.participants.find((x: { personId: string }) => x.personId === p).roles;
    expect(roles(c.m1)).not.toContain('alleged-maltreator');
    expect(roles(c.m2)).toContain('alleged-maltreator');
    expect(v.history.map((h: { action: string }) => h.action)).toContain(
      'investigation.allegations-expunged',
    );
  });

  it('the special user sees the allegation types the agency keeps after expungement (configuration)', async () => {
    const c = cases['partial']!;
    expect((await view(c.id, 'specialUser')).allegations).toHaveLength(2);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE config.configuration_version v
          SET payload = jsonb_set(v.payload, '{rules}',
            '[{"id":"sexual-abuse","when":[{"eq":"sexual-abuse"}],"then":{"retained":true}},
              {"id":"none","when":[{"any":true}],"then":{"retained":false}}]'::jsonb)
         FROM config.configuration_object o
        WHERE v.object_id = o.id AND o.key = 'cps-ir.expunged-retained-types'`,
    );
    const special = await view(c.id, 'specialUser');
    expect(special.allegations.map((a: { id: string }) => a.id)).toContain(c.allegations['m1-sexual']);
    expect(special.allegations.map((a: { id: string }) => a.id)).not.toContain(c.allegations['m1-physical']);
    expect(special.participants.find((p: { personId: string }) => p.personId === c.m1).roles).toContain(
      'alleged-maltreator',
    );
    expect((await view(c.id)).allegations).toHaveLength(2);
  });

  it('a full expungement closes the record to everyone but the expunged read (TC001)', async () => {
    const c = cases['partial']!;
    await backdate(c, ['m2-sexual', 'm2-physical']);
    await api()
      .post(`${caseUrl(c.id)}/transitions/expunge-retention`)
      .set(await as('appealWorker'))
      .send({ note: 'SYN retention review: record expired' })
      .expect(201);
    for (const user of ['supervisor', 'appealWorker', 'caseworker'])
      await api()
        .get(caseUrl(c.id))
        .set(await as(user))
        .expect(403);
    expect((await view(c.id, 'specialUser')).status).toBe('expunged');
    const listed = async (user: string, q: string, scope = 'team') =>
      (
        await api()
          .get(`/api/v1/investigation/cases?scope=${scope}${q}`)
          .set(await as(user))
          .expect(200)
      ).body.map((r: { id: string }) => r.id);
    expect(await listed('supervisor', '&expunged=true')).not.toContain(c.id);
    // Increment 191 (APX-23; S3-EXP r13): the list the basic search reads finds the expunged record
    // for the special user who asks, though it is not their case; never without asking.
    expect(await listed('specialUser', '&expunged=true')).toContain(c.id);
    expect(await listed('specialUser', '')).not.toContain(c.id);
    expect(await listed('appealWorker', '&expunged=true')).not.toContain(c.id);
    // The special user's own list tab is My appeals: the expunged record shows there too when asked.
    expect(await listed('specialUser', '&expunged=true', 'appeals')).toContain(c.id);
    expect(await listed('specialUser', '', 'appeals')).not.toContain(c.id);
  });

  it('an appeal stage decision changes that allegation’s finding only (S3-IR row 64)', async () => {
    const c = await completedCase('Appealford', {
      'm1-sexual': 'ruled-out',
      'm1-physical': 'unsubstantiated',
      'm2-sexual': 'ruled-out',
      'm2-physical': 'indicated',
    });
    cases['appeal'] = c;
    await api()
      .post(`${caseUrl(c.id)}/transitions/assign-appeal`)
      .set(await as('supervisor'))
      .send({
        appealWorkerId: t.users['appealWorker']!.id,
        appellant: 'SYN Appellant',
        receivedOn: '2026-10-07',
        grounds: 'SYN disputes the finding',
      })
      .expect(201);
    const before = await view(c.id, 'appealWorker');
    expect(before.appeals.stages.map((s: { key: string }) => s.key)).toEqual([
      'supervisory-conference',
      'administrative-hearing',
      'circuit-court',
      'intermediate-appellate-court',
      'highest-court',
    ]);
    const stage = `${caseUrl(c.id)}/appeals/${c.allegations['m2-physical']}/stages/administrative-hearing`;
    const answers = { hearingHeld: 'yes', hearingOn: '2026-10-20', decision: 'unsubstantiated' };
    await api()
      .put(stage)
      .set(await as('otherAppeal'))
      .set('If-Match', String(before.version))
      .send({ answers })
      .expect(403);
    await api()
      .put(stage)
      .set(await as('appealWorker'))
      .set('If-Match', String(before.version - 1))
      .send({ answers })
      .expect(409);
    await api()
      .put(`${caseUrl(c.id)}/appeals/${c.allegations['m2-physical']}/stages/syn-unknown-stage`)
      .set(await as('appealWorker'))
      .set('If-Match', String(before.version))
      .send({ answers })
      .expect(422);
    await api()
      .put(stage)
      .set(await as('appealWorker'))
      .set('If-Match', String(before.version))
      .send({ answers })
      .expect(200);
    const after = await view(c.id, 'appealWorker');
    const row = (key: string) =>
      after.appeals.rows.find((r: { allegationId: string }) => r.allegationId === c.allegations[key]);
    expect(row('m2-physical')).toMatchObject({
      investigationFinding: 'indicated',
      appealedFinding: 'unsubstantiated',
      finding: 'unsubstantiated',
    });
    expect(row('m2-physical').stages[0]).toMatchObject({
      stage: 'administrative-hearing',
      decision: 'unsubstantiated',
    });
    expect(row('m1-physical')).toMatchObject({ finding: 'unsubstantiated', appealedFinding: null });
    expect(after.disposition).toBe('unsubstantiated');
  });

  it('every appealed allegation is finalized before the appeal is closed', async () => {
    const c = cases['appeal']!;
    await api()
      .post(`${caseUrl(c.id)}/transitions/decide-appeal`)
      .set(await as('appealWorker'))
      .send({ decision: 'modified', note: 'SYN OAH modified the finding' })
      .expect(422);
    const v = await view(c.id, 'appealWorker');
    const finalize = `${caseUrl(c.id)}/appeals/${c.allegations['m2-physical']}/finalize`;
    const done = await api()
      .put(finalize)
      .set(await as('appealWorker'))
      .set('If-Match', String(v.version))
      .send({
        finalFinding: 'unsubstantiated',
        finalizedOn: '2026-10-21',
        comment: 'SYN final',
        approve: true,
      })
      .expect(200);
    await api()
      .put(finalize)
      .set(await as('appealWorker'))
      .set('If-Match', String(done.body.version))
      .send({ finalFinding: 'indicated', finalizedOn: '2026-10-22', approve: true })
      .expect(422);
    const decided = await api()
      .post(`${caseUrl(c.id)}/transitions/decide-appeal`)
      .set(await as('appealWorker'))
      .send({ decision: 'modified', note: 'SYN OAH modified the finding' })
      .expect(201);
    expect(decided.body).toMatchObject({ status: 'appeal-decided', disposition: 'unsubstantiated' });
  });

  it('an unnamed option replaces the maltreator with an unnamed person card (S3-IR rows 69–71)', async () => {
    const c = cases['appeal']!;
    const expunge = async (key: string, body: object, version: number, status = 200) =>
      api()
        .put(`${caseUrl(c.id)}/appeals/${c.allegations[key]}/expungement`)
        .set(await as('appealWorker'))
        .set('If-Match', String(version))
        .send(body)
        .expect(status);
    let v = await view(c.id, 'appealWorker');
    let r = await expunge(
      'm1-sexual',
      { action: 'change-to-indicated-unnamed', narrative: 'SYN order' },
      v.version,
    );
    v = await view(c.id, 'appealWorker');
    const row = v.appeals.rows.find(
      (x: { allegationId: string }) => x.allegationId === c.allegations['m1-sexual'],
    );
    expect(row).toMatchObject({
      modifiedFinding: 'indicated',
      finding: 'indicated',
      expungementAction: 'change-to-indicated-unnamed',
    });
    expect(row.maltreatorPersonId).not.toBe(c.m1);
    const card = v.participants.find((p: { personId: string }) => p.personId === row.maltreatorPersonId);
    expect(card).toMatchObject({
      roles: ['alleged-maltreator'],
      person: { givenName: 'Unnamed', familyName: 'Unnamed' },
    });
    // Sam is still the named maltreator of the physical abuse allegation.
    expect(v.participants.find((p: { personId: string }) => p.personId === c.m1).roles).toContain(
      'alleged-maltreator',
    );
    await expunge('m1-sexual', { action: 'remove-maltreator' }, r.body.version, 422);
    r = await expunge('m1-physical', { action: 'change-to-unsubstantiated' }, r.body.version);
    v = await view(c.id, 'appealWorker');
    expect(v.participants.find((p: { personId: string }) => p.personId === c.m1).roles).not.toContain(
      'alleged-maltreator',
    );
    await expunge(
      'm2-sexual',
      { action: 'remove-maltreator', manualExpungementComplete: true },
      r.body.version,
    );
    const regular = await view(c.id);
    expect(regular.allegations.map((a: { id: string }) => a.id)).not.toContain(c.allegations['m2-sexual']);
    expect(regular.history.map((h: { action: string }) => h.action)).toContain(
      'investigation.allegation-expunged',
    );
  });

  it('"Do not expunge" is recorded without changing the allegation', async () => {
    const c = cases['appeal']!;
    const v = await view(c.id, 'appealWorker');
    await api()
      .put(`${caseUrl(c.id)}/appeals/${c.allegations['m2-physical']}/expungement`)
      .set(await as('appealWorker'))
      .set('If-Match', String(v.version))
      .send({ doNotExpunge: true, narrative: 'SYN no order received' })
      .expect(200);
    const row = (await view(c.id, 'appealWorker')).appeals.rows.find(
      (x: { allegationId: string }) => x.allegationId === c.allegations['m2-physical'],
    );
    expect(row).toMatchObject({ doNotExpunge: true, expungementAction: null, finding: 'unsubstantiated' });
  });
});
