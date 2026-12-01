import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, caseView, decide, KIN_REASON, openCase } from './oohc-flow.js';
import { permanentExitEndsProgram } from './placement-exit-266.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 176 (CJAMS fidelity, FD 15; MAP r127-260; suites S-ADP r25-45, r97-101, S-GAP r50-59,
 * r92-95, r116): the CJAMS removal form, its start date checklist and what approval does; the Add
 * Provider fields, a declined response, return and resubmit, edit, exit and void, no overlap, the
 * assistance date guards; living arrangements without a removal, overlap by family, hospitalization
 * on approval. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)('Increment 176: CJAMS removal, placement and living arrangement', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const view = () => caseView(api, as, s['case']!);
  const pending = async (kind: string) =>
    (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body.filter((a: { kind: string }) => a.kind === kind).length;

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
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    for (const [id, name, type, licence] of [
      ['SYN-PRV-11', 'SYN Kinship Home Hazel', 'kin-home', 'provisional'],
      ['SYN-PRV-12', 'SYN Foster Home Maple', 'foster-home', 'licensed'],
    ]) {
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 2, $6, $6)`,
        [t.agencyId, id, name, type, licence, t.users['supervisor']!.id],
      );
    }
    const opened = await openCase(api, as, t.users, 'Cjamsfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('removal: CJAMS answers, start date checklist, and what approval does', async () => {
    const answers = { neglect: 'applies', 'physical-abuse': 'does-not-apply' };
    const body = {
      childPersonId: s['child'],
      removedAt: '2018-06-01T12:00:00Z',
      manner: 'court-ordered',
      legalCustody: 'agency',
      circumstances: 'SYN: removed after the child was found alone at home.',
      noUnsafeReason: 'SYN: police removal at night before the safety assessment.',
      environmentAtRemoval: 'parent',
      placedOnEntry: 'foster-home',
      circumstanceAnswers: answers,
      removedFrom: {
        primaryCaregiverPersonId: s['parent'],
        primaryAddress: '1 SYN Way',
        primaryAddressVerified: true,
      },
      efforts: { factor: 'imminent-risk', reasonableEfforts: 'child-oriented-activity' },
      disability: {
        diagnosed: 'yes',
        conditions: { adhd: 'yes', autism: 'no' },
        details: {
          adhd: { status: 'existing', startOn: '2024-02-01', comments: 'SYN: evaluated at school' },
        },
      },
      shelterAuthorization: { completed: 'yes', completedBy: 'manual' },
    };
    const removals = `/api/v1/casework/cases/${s['case']}/removals`;
    const noShelterHow = await api()
      .post(removals)
      .set(await as('caseworker'))
      .send({ ...body, shelterAuthorization: { completed: 'yes' } })
      .expect(422);
    expect(noShelterHow.body.details[0].code).toBe('REQUIRED');
    const noStart = await api()
      .post(removals)
      .set(await as('caseworker'))
      .send({ ...body, disability: { conditions: { adhd: 'yes' }, details: {} } })
      .expect(422);
    expect(noStart.body.details[0].field).toBe('disability.details.adhd');
    s['removal'] = (
      await api()
        .post(removals)
        .set(await as('caseworker'))
        .send(body)
        .expect(201)
    ).body.id;
    let c = await view();
    const checks = (key: string) => c.removals[0].checks.find((x: { key: string }) => x.key === key);
    // Not every circumstance is answered; the child (born 2019) was "removed" before birth.
    expect(checks('removal-recorded')).toMatchObject({ met: false });
    expect(checks('start-birth-date')).toMatchObject({ met: false });
    // Increment 184 (OOH-4): no negative age shown as done while the birth date is after the removal.
    expect(checks('start-under-18')).toMatchObject({ met: false });
    expect(checks('start-under-18').detail).not.toMatch(/Age -/);
    expect(checks('start-legal-custody')).toMatchObject({ met: false, advisory: true });
    expect(checks('start-citizenship')).toMatchObject({ met: false, advisory: true });
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    const codes = (
      await api()
        .get('/api/v1/config/code-tables/removal-reason/values')
        .set(await as('caseworker'))
        .expect(200)
    ).body.map((v: { key: string }) => v.key) as string[];
    expect(codes).toHaveLength(33);
    const all = Object.fromEntries(codes.map((k) => [k, k === 'neglect' ? 'applies' : 'does-not-apply']));
    await api()
      .put(`/api/v1/casework/removals/${s['removal']}`)
      .set({ ...(await as('caseworker')), 'If-Match': String(c.removals[0].version) })
      .send({ ...body, removedAt: ago(10), circumstanceAnswers: all })
      .expect(200);
    c = await view();
    expect(c.removals[0]).toMatchObject({
      reasons: ['neglect'],
      placedOnEntry: 'foster-home',
      removedFrom: { primaryCaregiverPersonId: s['parent'], primaryAddressVerified: true },
      shelterAuthorization: { completed: 'yes', completedBy: 'manual' },
    });
    expect(checks('removal-recorded')).toMatchObject({ met: true });
    expect(checks('start-birth-date')).toMatchObject({ met: true });
    expect(checks('start-under-18')).toMatchObject({ met: true });
    expect(checks('start-under-18').detail).toMatch(/^Age \d+ at removal$/);
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.removal')).status).toBe(201);
    const programs = await tenantQuery<{ program_area: string; start_on: string }>(
      t.pool,
      t.agencyId,
      `SELECT program_area, to_char(start_on, 'YYYY-MM-DD') AS start_on FROM person.program_assignment
       WHERE person_id = $1 AND record_id = $2 AND program_area = 'out-of-home'`,
      [s['child'], s['case']],
    );
    expect(programs).toHaveLength(1);
    const conditions = await tenantQuery<{ afcars_condition: string }>(
      t.pool,
      t.agencyId,
      `SELECT afcars_condition FROM person.health_record WHERE person_id = $1 AND type = 'condition'`,
      [s['child']],
    );
    expect(conditions.map((r) => r.afcars_condition)).toEqual(['adhd']);
  });

  it(
    'placement: decline, return and resubmit, edit, date guards, exit, no overlap and void',
    { timeout: 180_000 },
    async () => {
      const providers = (
        await api()
          .get('/api/v1/provider/providers')
          .set(await as('caseworker'))
          .expect(200)
      ).body;
      const id = (n: string) => providers.find((p: { name: string }) => p.name.endsWith(n)).id as string;
      const place = `/api/v1/casework/removals/${s['removal']}/placements`;
      const declined = await api()
        .post(place)
        .set(await as('caseworker'))
        .send({
          providerId: id('Hazel'),
          startAt: ago(9),
          details: {
            responseAccepted: 'no',
            declineReason: 'no-capacity',
            // Increment 243 (B6): Comments* on a decline.
            responseComments: 'SYN: the home is full this month.',
            structure: 'relative-foster-care',
          },
        })
        .expect(201);
      expect(declined.body).toMatchObject({ status: 'declined', setting: 'foster-family-relative' });
      expect(await pending('casework.placement')).toBe(0);
      const details = {
        responseAccepted: 'yes',
        structure: 'regular-foster-care',
        relationshipToChild: 'non-relative',
        luggage: { had: 'no', newPurchased: 'yes' },
      };
      const noReason = await api()
        .post(place)
        .set(await as('caseworker'))
        .send({ providerId: id('Maple'), startAt: ago(9), details })
        .expect(422);
      expect(noReason.body.details[0].code).toBe('JUSTIFICATION_REQUIRED');
      const p1 = (
        await api()
          .post(place)
          .set(await as('caseworker'))
          .send({
            providerId: id('Maple'),
            startAt: ago(9),
            details,
            justification: 'SYN: no relative could take the child.',
          })
          .expect(201)
      ).body;
      expect(p1).toMatchObject({ status: 'submitted', setting: 'foster-family-non-relative' });
      expect(p1.details.referralSentOn).toBeTruthy();
      expect((await decide(api, as, 'casework.placement', 'return')).status).toBe(201);
      let c = await view();
      const row = () => c.removals[0].placements.find((p: { id: string }) => p.id === p1.id);
      expect(row()).toMatchObject({ status: 'returned', statusLabel: 'Returned for changes' });
      const edit = async (version: number, extra: Record<string, unknown> = {}) =>
        api()
          .put(`/api/v1/casework/placements/${p1.id}`)
          .set(await as('caseworker'))
          .set('If-Match', String(version))
          .send({
            startAt: ago(8.5),
            setting: 'foster-family-non-relative',
            justification: 'SYN: no relative could take the child that night.',
            details,
            ...extra,
          });
      expect((await edit(row().version)).status).toBe(200);
      await api()
        .post(`/api/v1/casework/placements/${p1.id}/transitions/resubmit`)
        .set(await as('caseworker'))
        .expect(201);
      expect((await decide(api, as, 'casework.placement')).status).toBe(201);
      c = await view();
      expect(row()).toMatchObject({ status: 'approved', statusLabel: 'Approved' });
      // An edit of an approved placement waits for the supervisor.
      expect((await edit(row().version, { details: { ...details, luggage: { had: 'yes' } } })).status).toBe(
        200,
      );
      c = await view();
      expect(row()).toMatchObject({ pendingAction: 'edit', statusLabel: 'Review' });
      expect((await decide(api, as, 'casework.placement-edit')).status).toBe(201);
      c = await view();
      expect(row()).toMatchObject({ pendingAction: null, details: { luggage: { had: 'yes' } } });
      // The current placement blocks another one (FD 15 ¶196).
      const overlap = await api()
        .post(place)
        .set(await as('caseworker'))
        .send({
          providerId: id('Hazel'),
          setting: 'foster-family-relative',
          startAt: ago(1),
          justification: KIN_REASON,
        })
        .expect(422);
      expect(overlap.body.details[0].code).toBe('OVERLAP');
      // Subsidy dates guard the exit and the next start (S-GAP r94, r116; increment 272, ADR-014: the
      // guardianship subsidy agreement). Synthetic rows.
      const [agreement] = await tenantQuery<{ id: string }>(
        t.pool,
        t.agencyId,
        `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type, start_on, end_on, signer1_signed_on, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, 'guardianship', 'state-guardianship', $4, '2037-03-02', $4, 'approved', 1, $5, $5) RETURNING id`,
        [t.agencyId, s['case'], s['child'], day(ago(3)), t.users['supervisor']!.id],
      );
      // A suspension waiting for the supervisor does not lift the overlap block (Q11).
      const [suspension] = await tenantQuery<{ id: string }>(
        t.pool,
        t.agencyId,
        `INSERT INTO finance.subsidy_suspension (id, agency_id, agreement_id, reason, from_on, source, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'other', $3, 'worker', 'review', 1, $4, $4) RETURNING id`,
        [t.agencyId, agreement!.id, day(ago(1)), t.users['supervisor']!.id],
      );
      const exitUrl = `/api/v1/casework/placements/${p1.id}/transitions/request-exit`;
      const late = await api()
        .post(exitUrl)
        .set(await as('caseworker'))
        .send({
          exitAt: new Date().toISOString(),
          exitType: 'change-of-placement',
          exitReason: 'child-needs',
        })
        .expect(422);
      expect(late.body.details[0].code).toBe('AFTER_AGREEMENT_START');
      const notPermanent = await api()
        .post(exitUrl)
        .set(await as('caseworker'))
        .send({ exitAt: ago(4), exitType: 'permanently-leaving', exitReason: 'child-needs' })
        .expect(422);
      expect(notPermanent.body.details[0].code).toBe('NOT_A_PERMANENT_EXIT');
      await api()
        .post(exitUrl)
        .set(await as('caseworker'))
        .send({
          exitAt: ago(4),
          exitType: 'change-of-placement',
          exitReason: 'child-needs',
          comments: 'SYN: closer to school.',
        })
        .expect(201);
      expect((await decide(api, as, 'casework.placement-exit')).status).toBe(201);
      const kin = { providerId: id('Hazel'), setting: 'foster-family-relative', justification: KIN_REASON };
      const early = await api()
        .post(place)
        .set(await as('caseworker'))
        .send({ ...kin, startAt: ago(2) })
        .expect(422);
      expect(early.body.details[0].code).toBe('OVERLAPS_SUBSIDY');
      const reviewOnly = await api()
        .post(place)
        .set(await as('caseworker'))
        .send({ ...kin, startAt: ago(0.5) })
        .expect(422);
      expect(reviewOnly.body.details[0].code).toBe('OVERLAPS_SUBSIDY');
      // Once approved, the suspension covers the placement start.
      await tenantQuery(
        t.pool,
        t.agencyId,
        `UPDATE finance.subsidy_suspension SET status = 'approved', approved_from_on = from_on WHERE id = $1`,
        [suspension!.id],
      );
      const p2 = (
        await api()
          .post(place)
          .set(await as('caseworker'))
          .send({ ...kin, startAt: ago(0.5) })
          .expect(201)
      ).body;
      expect((await decide(api, as, 'casework.placement')).status).toBe(201);
      await tenantQuery(
        t.pool,
        t.agencyId,
        `UPDATE finance.subsidy_agreement SET status = 'ended', ended_on = start_on WHERE id = $1`,
        [agreement!.id],
      );
      // Increment 184 (OOH-42): an open living arrangement refuses a permanent exit when it is sent,
      // not only when the supervisor approves it.
      const college = (
        await api()
          .post(`/api/v1/casework/removals/${s['removal']}/living-arrangements`)
          .set(await as('caseworker'))
          .send({ type: 'college', startAt: ago(0.4) })
          .expect(201)
      ).body.id as string;
      const openArrangement = await api()
        .post(`/api/v1/casework/placements/${p2.id}/transitions/request-exit`)
        .set(await as('caseworker'))
        .send({
          exitAt: new Date().toISOString(),
          exitType: 'permanently-leaving',
          exitReason: 'adoption-non-relative',
        })
        .expect(422);
      expect(openArrangement.body.details[0].code).toBe('OPEN_LIVING_ARRANGEMENT');
      expect((await decide(api, as, 'casework.living-arrangement')).status).toBe(201);
      await api()
        .post(`/api/v1/casework/living-arrangements/${college}/end`)
        .set(await as('caseworker'))
        .send({ endAt: ago(0.1) })
        .expect(201);
      // A permanent exit ends the removal with the exit date and the AFCARS reason (S-ADP r97-101).
      // Increment 266: and the out-of-home program assignment, on approval only.
      await permanentExitEndsProgram(api, as, t, {
        placement: p2.id,
        child: s['child']!,
        caseId: s['case']!,
      });
      c = await view();
      expect(c.removals[0]).toMatchObject({ status: 'ended', exit: { reason: 'adoption' } });
      expect(c.removals[0].placements.find((p: { id: string }) => p.id === p2.id)).toMatchObject({
        status: 'ended',
        endReason: 'exit',
        exit: { type: 'permanently-leaving', reason: 'adoption-non-relative' },
      });
      // Void a record entered in error; it leaves AFCARS and payments (status voided).
      await api()
        .post(`/api/v1/casework/placements/${p1.id}/transitions/request-void`)
        .set(await as('caseworker'))
        .send({ reason: 'SYN: recorded on the wrong child.' })
        .expect(201);
      expect((await decide(api, as, 'casework.placement-void')).status).toBe(201);
      c = await view();
      expect(row()).toMatchObject({ status: 'voided', voidReason: 'SYN: recorded on the wrong child.' });
    },
  );
});
