import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localWeekdayHour } from '../src/modules/casework/internal/removal-rules.js';
import { staleThenCurrent } from './if-match-steps.js';
import { caseView as view, decide, exitPlacement } from './oohc-flow.js';
import { removalVersion as versionOf, screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 8 exit criterion (model2.json `removal`, FD 15): an investigation's approved service
 * connection opens a child-protection service case; the family worker records a removal that the
 * supervisor approves; placements follow the setting rules and are approved; the child exits care
 * with approval and only then can the case close. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

/** The case plan (increment 20) and placement plan (increment 28) timers run beside those checked here. */
// Increment 189 (OOH-55): the court-ordered removal also starts the dependency petition timer.
const notCasePlan = (x: { key: string }) =>
  x.key !== 'case-plan-due' &&
  !x.key.startsWith('placement-plan-due:') &&
  !x.key.startsWith('cina-petition-due:');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const DAY = 24 * 3600 * 1000;
const KIN = 'SYN: the relative home keeps the child with family and school.';
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

describe.skipIf(!url)('Child removal and foster care placement end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  const caseView = () => view(api, as, s['case']!);
  // Increment 176: the shared steps of oohc-flow.ts (an explicit approver: no after-hours switch).
  const approve = (kind: string, decision: 'approve' | 'return' = 'approve', who = 'supervisor') =>
    decide(api, as, kind, decision, who);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    for (const [id, name, type, licence] of [
      ['SYN-PRV-1', 'SYN Kinship Home Aspen', 'kin-home', 'provisional'],
      ['SYN-PRV-2', 'SYN Foster Home Birch', 'foster-home', 'licensed'],
      ['SYN-PRV-3', 'SYN Foster Home Suspended', 'foster-home', 'suspended'],
    ]) {
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 2, $6, $6)`,
        [t.agencyId, id, name, type, licence, t.users['supervisor']!.id],
      );
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  it('flow 1: an approved service connection on the investigation opens a child-protection case', async () => {
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    const investigation = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${investigation}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${investigation}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: the child cannot stay home safely' })
      .expect(201);
    expect((await approve('investigation.case-request')).status).toBe(201);
    const inv = await api()
      .get(investigation)
      .set(await as('caseworker'))
      .expect(200);
    expect(inv.body.connectedServiceCase).toMatchObject({ status: 'to-be-assigned' });
    expect(inv.body.links.serviceCase).toContain(inv.body.connectedServiceCase.id);
    s['case'] = inv.body.connectedServiceCase.id;
    // Q8-6: the investigation worker reads the connected case while the investigation is open.
    await api()
      .get(`/api/v1/casework/cases/${s['case']}`)
      .set(await as('caseworker'))
      .expect(200);
    await api()
      .get(`/api/v1/casework/cases/${s['case']}`)
      .set(await as('otherWorker'))
      .expect(403);
    // A second connection for the same report is refused.
    await api()
      .post(`${investigation}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: second request' })
      .expect(422);
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    const c = await caseView();
    expect(c).toMatchObject({
      status: 'open',
      caseLabel: 'Child protection case',
      programArea: 'child-protection',
      subProgramArea: 'ongoing-cps',
      removals: [],
    });
    expect(c.members.map((m: { roles: string[] }) => m.roles[0]).sort()).toEqual(['child', 'parent']);
    // No in-home services time limit on an ongoing child-protection case (casework.case-config).
    expect(c.timers).toEqual([]);
  });

  it('removal: recorded by the family worker for a child of the case, then approved', async () => {
    const body = {
      childPersonId: s['child'],
      removedAt: ago(3),
      manner: 'court-ordered',
      reasons: ['neglect', 'inadequate-housing'],
      caretakerStructure: 'single-female',
      legalCustody: 'agency',
      circumstances: 'SYN: removed after the child was found alone at home.',
    };
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/removals`)
      .set(await as('otherWorker'))
      .send(body)
      .expect(403);
    const notChild = await api()
      .post(`/api/v1/casework/cases/${s['case']}/removals`)
      .set(await as('caseworker'))
      .send({ ...body, childPersonId: s['parent'] })
      .expect(422);
    expect(notChild.body.details[0].code).toBe('NOT_A_CHILD');
    const badCode = await api()
      .post(`/api/v1/casework/cases/${s['case']}/removals`)
      .set(await as('caseworker'))
      .send({ ...body, manner: 'not-a-manner' })
      .expect(422);
    expect(badCode.body.details[0].code).toBe('UNKNOWN_CODE');
    const created = await api()
      .post(`/api/v1/casework/cases/${s['case']}/removals`)
      .set(await as('caseworker'))
      .send(body)
      .expect(201);
    s['removal'] = created.body.id;
    expect(created.body).toMatchObject({ status: 'draft', episodeNo: 1 });
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/removals`)
      .set(await as('caseworker'))
      .send(body)
      .expect(422);
    // Increment 132/142 (F4): If-Match is the removal version; a refused edit leaves it unchanged.
    const version = await versionOf(api, await as('caseworker'), s['case']!, s['removal']!);
    const early = await api()
      .put(`/api/v1/casework/removals/${s['removal']}/shelter-hearing`)
      .set({ ...(await as('caseworker')), 'If-Match': String(version) })
      .send({
        shelterHearingOn: ago(10).slice(0, 10),
        contraryToWelfare: true,
        removalNecessary: true,
        reasonableEfforts: true,
      })
      .expect(422);
    expect(early.body.details[0].code).toBe('BEFORE_REMOVAL');
    // Increment 132/142 (F4): If-Match is the removal version; a stale one is refused with 409.
    const hearing = {
      shelterHearingOn: ago(2).slice(0, 10),
      contraryToWelfare: true,
      removalNecessary: true,
    };
    const hearingUrl = `/api/v1/casework/removals/${s['removal']}/shelter-hearing`;
    await staleThenCurrent(
      api,
      await as('caseworker'),
      hearingUrl,
      { ...hearing, reasonableEfforts: false },
      version,
    );
    // Q8-4: no unsafe safety decision on the investigation, so a reason is needed first.
    let view = await caseView();
    expect(view.removals[0].checks.find((x: { key: string }) => x.key === 'unsafe-or-reason')).toMatchObject({
      met: false,
    });
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    const beforeReason = await versionOf(api, await as('caseworker'), s['case']!, s['removal']!);
    await api()
      .put(`/api/v1/casework/removals/${s['removal']}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(beforeReason) })
      .send({ ...body, noUnsafeReason: 'SYN: police removal at night before the safety assessment.' })
      .expect(200);
    view = await caseView();
    // Increment 176: the checklist's advisory items (legal custody, citizenship) do not block.
    expect(
      view.removals[0].checks.every((x: { met: boolean; advisory?: boolean }) => x.met || x.advisory),
    ).toBe(true);
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    // A placement waits until the removal is approved.
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: '00000000-0000-7000-8000-000000000001',
        setting: 'foster-family-relative',
        startAt: ago(2),
      })
      .expect(422);
    // Q8-5: outside the default office hours (Mon–Fri 08:00–16:59, agency time) only holders of
    // the after-hours permission approve; the director has it by default.
    const { weekday, hour } = localWeekdayHour(new Date(), 'America/Chicago');
    if (weekday <= 5 && hour >= 8 && hour <= 16) {
      expect((await approve('casework.removal')).status).toBe(201);
    } else {
      expect((await approve('casework.removal')).status).toBe(403);
      expect((await approve('casework.removal', 'approve', 'director')).status).toBe(201);
    }
    const c = await caseView();
    expect(c.removals[0]).toMatchObject({
      status: 'in-care',
      statusLabel: 'In care',
      shelterHearing: { contraryToWelfare: true, removalNecessary: true, reasonableEfforts: false },
      placements: [],
    });
  });

  it('placement: provider rules, start dates, least-restrictive justification and approval', async () => {
    const providers = await api()
      .get('/api/v1/provider/providers')
      .set(await as('caseworker'))
      .expect(200);
    const byName = (n: string) =>
      providers.body.find((p: { name: string }) => p.name.endsWith(n)).id as string;
    const kin = byName('Aspen');
    const foster = byName('Birch');
    const url = `/api/v1/casework/removals/${s['removal']}/placements`;
    const post = async (body: object, status: number) =>
      api()
        .post(url)
        .set(await as('caseworker'))
        .send(body)
        .expect(status);
    // Increment 176 (FD 15 ¶183): a relative home needs the least-restrictive explanation too.
    const kinAt = (days: number) => ({
      providerId: kin,
      setting: 'foster-family-relative',
      startAt: ago(days),
      justification: KIN,
    });
    const suspended = await post(
      {
        providerId: byName('Suspended'),
        setting: 'foster-family-non-relative',
        startAt: ago(2),
        justification: 'SYN: no relative available',
      },
      422,
    );
    expect(suspended.body.details[0].code).toBe('PROVIDER_SUSPENDED');
    expect((await post(kinAt(5), 422)).body.details[0].code).toBe('BEFORE_REMOVAL');
    const needsReason = await post(
      { providerId: foster, setting: 'foster-family-non-relative', startAt: ago(2) },
      422,
    );
    expect(needsReason.body.details[0].code).toBe('JUSTIFICATION_REQUIRED');
    await post(
      {
        providerId: foster,
        setting: 'foster-family-non-relative',
        startAt: ago(2.5),
        justification: 'SYN: no relative could be reached on the night of removal.',
      },
      201,
    );
    await post(kinAt(1), 422);
    expect((await approve('casework.placement')).status).toBe(201);
    // Increment 176 (FD 15 ¶196): no overlap with the current placement; it is exited first.
    for (const days of [2.6, 1]) expect((await post(kinAt(days), 422)).body.details[0].code).toBe('OVERLAP');
    const first = (await caseView()).removals[0].placements[0].id as string;
    await exitPlacement(api, as, first, {
      exitAt: ago(1.1),
      exitType: 'change-of-placement',
      exitReason: 'child-needs',
    });
    await post(kinAt(1), 201);
    expect((await approve('casework.placement')).status).toBe(201);
    const c = await caseView();
    const [current, previous] = c.removals[0].placements;
    expect(current).toMatchObject({ status: 'approved', setting: 'foster-family-relative', endAt: null });
    expect(current.provider.name).toBe('SYN Kinship Home Aspen');
    expect(previous).toMatchObject({
      status: 'ended',
      endReason: 'moved',
      exit: { type: 'change-of-placement' },
    });
  });

  it('living arrangement: a runaway starts the missing-child report and blocks exit until it ends', async () => {
    const url = `/api/v1/casework/removals/${s['removal']}/living-arrangements`;
    const early = await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ type: 'runaway', startAt: ago(5) })
      .expect(422);
    expect(early.body.details[0].code).toBe('BEFORE_REMOVAL');
    const runaway = (
      await api()
        .post(url)
        .set(await as('caseworker'))
        .send({ type: 'runaway', startAt: ago(0.5), note: 'SYN: did not come home from school.' })
        .expect(201)
    ).body.id as string;
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ type: 'hospital', startAt: ago(0.2) })
      .expect(422);
    // Increment 176: a living arrangement goes to the supervisor (FD 15 ¶228-238).
    expect((await approve('casework.living-arrangement')).status).toBe(201);
    let c = await caseView();
    expect(c.timers.filter(notCasePlan).map((x: { label: string }) => x.label)).toEqual([
      expect.stringMatching(/^Report the missing child/),
    ]);
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/request-exit`)
      .set(await as('caseworker'))
      .send({ exitAt: new Date().toISOString(), exitReason: 'reunification' })
      .expect(422);
    const missing = c.removals[0].livingArrangements.find((a: { id: string }) => a.id === runaway);
    await api()
      .put(`/api/v1/casework/living-arrangements/${runaway}/report`)
      .set({ ...(await as('caseworker')), 'If-Match': String(missing.version) })
      .send({ reportedAt: ago(0.4), reference: 'SYN-LE-0001' })
      .expect(200);
    c = await caseView();
    const away = c.removals[0].livingArrangements.find((a: { id: string }) => a.id === runaway);
    await staleThenCurrent(
      api,
      await as('caseworker'),
      `/api/v1/casework/living-arrangements/${runaway}/report`,
      { reportedAt: ago(0.4), reference: 'SYN-LE-0001' },
      away.version,
    );
    expect(c.timers.filter(notCasePlan)).toEqual([]);
    await api()
      .post(`/api/v1/casework/living-arrangements/${runaway}/end`)
      .set(await as('caseworker'))
      .send({ endAt: ago(0.1), note: 'SYN: found safe at a friend’s home.' })
      .expect(201);
    c = await caseView();
    expect(c.removals[0].livingArrangements[0]).toMatchObject({
      type: 'runaway',
      reportReference: 'SYN-LE-0001',
    });
    expect(c.removals[0].livingArrangements[0].endAt).toBeTruthy();
  });

  it('exit from care: approved, ends the placement, and only then may the case close', async () => {
    let c = await caseView();
    expect(c.closureChecks.find((x: { key: string }) => x.key === 'no-child-in-care')).toMatchObject({
      met: false,
    });
    const url = `/api/v1/casework/removals/${s['removal']}/transitions/request-exit`;
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({ exitAt: ago(4), exitReason: 'reunification' })
      .expect(422);
    await api()
      .post(url)
      .set(await as('caseworker'))
      .send({
        exitAt: new Date().toISOString(),
        exitReason: 'reunification',
        note: 'SYN: home is safe again.',
      })
      .expect(201);
    expect((await approve('casework.removal-exit')).status).toBe(201);
    c = await caseView();
    expect(c.removals[0]).toMatchObject({ status: 'ended', exit: { reason: 'reunification' } });
    expect(c.removals[0].placements[0]).toMatchObject({ status: 'ended', endReason: 'exit' });
    // No child left in care: the case plan is no longer due (increment 20).
    expect(c.timers.map((x: { key: string }) => x.key)).not.toContain('case-plan-due');
    expect(c.closureChecks.find((x: { key: string }) => x.key === 'no-child-in-care')).toMatchObject({
      met: true,
    });
    const audit = await tenantQuery<{ action: string }>(
      t.pool,
      t.agencyId,
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action LIKE 'casework.%' ORDER BY occurred_at`,
      [s['case']],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'casework.removal-recorded',
        'casework.removal-approved',
        'casework.placement-approved',
        'casework.exited-care',
      ]),
    );
    // Increment 266: the out-of-home program assignment the removal opened ends with it.
    const ooh = await tenantQuery<{ end_on: string | null; end_reason: string | null }>(
      t.pool,
      t.agencyId,
      `SELECT end_on::text, end_reason FROM person.program_assignment
       WHERE record_id = $1 AND program_area = 'out-of-home' AND deleted_at IS NULL`,
      [s['case']],
    );
    expect(ooh.length).toBeGreaterThan(0);
    for (const a of ooh) expect(a).toMatchObject({ end_on: expect.any(String), end_reason: 'exited-care' });
  });
});
