import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { ago, approvedPlacement, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 275 (ADR-014; GAP3-10…3-21, ADP3-35…3-42; Q9, Q10, D6): the rate periods of a
 * guardianship and an adoption agreement. The agreements and the guardianship record are written
 * directly (their screens come in 269/270/274/282). Synthetic data and amounts only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!url)('subsidy rate periods (increment 275)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  type Key = 'case' | 'child' | 'provider' | 'guardianship' | 'start' | 'gap' | 'cap' | 'p1' | 'p2' | 'adp';
  const s = {} as Record<Key, string>;
  const q = <R extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, sql, params);
  const view = async (program: string, who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/subsidy-rates`)
        .query({ childPersonId: s['child'], program })
        .set(await as(who))
        .expect(200)
    ).body;
  const add = async (agreementId: string, body: Record<string, unknown>) =>
    api()
      .post(`/api/v1/finance/subsidy-agreements/${agreementId}/rates`)
      .set(await as('caseworker'))
      .send(body);
  const version = async (id: string) =>
    String(
      (
        await q<{ version: number }>(`SELECT version FROM finance.subsidy_rate_period WHERE id = $1`, [id])
      )[0]!.version,
    );
  const submit = async (id: string) =>
    api()
      .post(`/api/v1/finance/subsidy-rates/${id}/transitions/submit`)
      .set(await as('caseworker'))
      .set('If-Match', await version(id));
  const inbox = async () =>
    (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as {
      id: string;
      version: number;
      kind: string;
      title: string;
      link?: string;
      group?: string;
      event?: string;
    }[];
  const decide = async (decision: 'approve' | 'return', note?: string) => {
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-rate')!;
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision, note });
  };
  const row = async (id: string) =>
    (
      await q<{
        status: string;
        end_on: string;
        approved_end_on: string | null;
        approval_on: string | null;
        rate_override: boolean;
        cap_cents: number | null;
      }>(
        `SELECT status, to_char(end_on, 'YYYY-MM-DD') end_on, to_char(approved_end_on, 'YYYY-MM-DD') approved_end_on,
              to_char(approval_on, 'YYYY-MM-DD') approval_on, rate_override, cap_cents
         FROM finance.subsidy_rate_period WHERE id = $1`,
        [id],
      )
    )[0]!;
  const agreement = async (program: string, startOn: string) =>
    (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
           start_on, end_on, provider1_ref_id, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, 'approved', 1, $9, $9) RETURNING id`,
        [
          t.agencyId,
          s['case'],
          s['child'],
          program,
          program === 'guardianship' ? 'title-iv-e-guardianship' : 'title-iv-e-adoption-assistance',
          startOn,
          addDays(startOn, 365 * 8),
          s['provider'],
          t.users['supervisor']!.id,
        ],
      )
    )[0]!.id;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users);
    s['case'] = opened.caseId;
    s['child'] = opened.child;
    const removal = await approvedRemoval(api, as, s['case'], s['child']);
    await approvedPlacement(t, api, as, removal, ago(9));
    s['provider'] = (
      await q<{ id: string }>(`SELECT id FROM provider.provider_ref WHERE external_id = 'SYN-PRV-265'`)
    )[0]!.id;
    // The guardianship record (increments 268-270): the closing checklist is not saved yet.
    s['guardianship'] = (
      await q<{ id: string }>(
        `INSERT INTO casework.guardianship (id, agency_id, case_id, child_person_id, status, workflow_version,
           application_status, disclosure_status, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'planning', 1, 'approved', 'approved', $4, $4) RETURNING id`,
        [t.agencyId, s['case'], s['child'], t.users['caseworker']!.id],
      )
    )[0]!.id;
    s['start'] = addDays(today(), -30);
    s['gap'] = await agreement('guardianship', s['start']);
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('defaults the period, knows the cap and waits for the closing checklist (GAP3-10, GAP3-11, Q10)', async () => {
    const v = await view('guardianship');
    expect(v.canWork).toBe(true);
    expect(v.agreement).toMatchObject({
      id: s['gap'],
      startOn: s['start'],
      providers: [{ providerId: 'SYN-PRV-265' }],
    });
    expect(v.defaults).toMatchObject({ transactionOn: today(), beginOn: s['start'] });
    const days = (Date.parse(v.defaults.endOn) - Date.parse(s['start'])) / 86_400_000 + 1;
    expect(days).toBeGreaterThanOrEqual(365);
    expect(days).toBeLessThanOrEqual(365);
    expect(v.cap.capCents).toBeGreaterThan(0);
    expect(v.cap.message).toMatch(/^The monthly amount cannot exceed the foster care rate of \$/);
    s['cap'] = String(v.cap.capCents);
    const locked = await add(s['gap'], {
      beginOn: v.defaults.beginOn,
      endOn: v.defaults.endOn,
      monthlyCents: 55_000,
    });
    expect(locked.status).toBe(422);
    expect(locked.body.message).toBe('Save the closing checklist first.');
    // Increment 270 (Q6): saving the closing checklist grants the guardianship, so the rate periods
    // are worked on a finalised guardianship (the save itself is covered by guardianship.int.spec).
    await q(
      `UPDATE casework.guardianship
          SET closing_completed_on = $1, home_study_confirmed = true, status = 'finalised', finalised_on = $1
        WHERE id = $2`,
      [today(), s['guardianship']],
    );
  });

  it('refuses more than 365 days and an amount above the cap for guardianship', async () => {
    const tooLong = await add(s['gap'], {
      beginOn: s['start'],
      endOn: addDays(s['start'], 365),
      monthlyCents: 55_000,
    });
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.details[0].code).toBe('rate-period-too-long');
    const above = await add(s['gap'], {
      beginOn: s['start'],
      endOn: addDays(s['start'], 300),
      monthlyCents: Number(s['cap']) + 1,
    });
    expect(above.status).toBe(422);
    expect(above.body.details[0].code).toBe('rate-above-cap');
  });

  it('saves Incomplete, keeps one pending period, sends for approval with the inbox row (GAP3-12, GAP3-14)', async () => {
    const v = await view('guardianship');
    const saved = await add(s['gap'], {
      beginOn: v.defaults.beginOn,
      endOn: v.defaults.endOn,
      monthlyCents: 55_000,
      rateType: 'negotiated',
      negotiatedOn: s['start'],
      notes: 'SYN negotiated with the guardian',
    });
    expect(saved.status).toBe(201);
    expect(saved.body.status).toBe('incomplete');
    s['p1'] = saved.body.id;
    // No payee chosen: the agreement's provider 1 (the payees fix; 273 pays the period's provider).
    const [payee] = await q<{ provider_ref_id: string | null }>(
      `SELECT provider_ref_id FROM finance.subsidy_rate_period WHERE id = $1`,
      [s['p1']],
    );
    expect(payee!.provider_ref_id).toBe(s['provider']);
    const second = await add(s['gap'], {
      beginOn: addDays(v.defaults.endOn, 1),
      endOn: addDays(v.defaults.endOn, 100),
      monthlyCents: 55_000,
    });
    expect(second.status).toBe(422);
    expect(second.body.details.map((d: { code: string }) => d.code)).toContain('rate-period-pending');
    expect((await view('guardianship')).addBlockedReason).toMatch(/finish it/);
    const sent = await submit(s['p1']);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect((await row(s['p1'])).status).toBe('review');
    expect((await row(s['p1'])).cap_cents).toBe(Number(s['cap']));
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-rate');
    expect(item).toMatchObject({
      group: 'guardianship-adoption',
      event: 'Guardianship agreement rate review',
      link: `/app/casework/cases/${s['case']}/subsidy-rates/${s['p1']}`,
    });
    expect(item!.title).toMatch(/^Guardianship agreement rate review · /);
    const located = await api()
      .get(`/api/v1/finance/subsidy-rates/${s['p1']}`)
      .set(await as('supervisor'))
      .expect(200);
    expect(located.body).toMatchObject({
      caseId: s['case'],
      childPersonId: s['child'],
      program: 'guardianship',
    });
  });

  it('lets the supervisor deny only with a reason, then approve: approval date = decision date (GAP3-15, GAP3-16, D6)', async () => {
    const sup = await view('guardianship', 'supervisor');
    expect(sup.periods[0].approval).toMatchObject({ id: expect.any(String) });
    expect((await view('guardianship')).periods[0].approval).toBeNull();
    expect((await decide('approve')).status).toBe(201);
    const r = await row(s['p1']);
    expect(r).toMatchObject({ status: 'approved', approval_on: today() });
    expect(r.approved_end_on).toBe(r.end_on);
    const v = await view('guardianship');
    expect(v.addBlockedReason).toBeNull();
    expect(v.rail.current).toMatchObject({ monthlyCents: 55_000, dailyCents: 1808 });
    expect(v.rail.nextPeriodBy).toBe(addDays(r.end_on, 1));
    const steps = await api()
      .get(`/api/v1/casework/guardianships/${s['guardianship']}/steps`)
      .set(await as('caseworker'))
      .expect(200);
    expect(steps.body.steps.find((x: { key: string }) => x.key === 'subsidy-rate')).toMatchObject({
      status: 'approved',
      available: true,
      locked: false,
    });
  });

  it('refuses an overlap; a denied renewal can be corrected (GAP3-21)', async () => {
    const overlap = await add(s['gap'], {
      beginOn: addDays(s['start'], 10),
      endOn: addDays(s['start'], 100),
      monthlyCents: 55_000,
    });
    expect(overlap.body.details.map((d: { code: string }) => d.code)).toContain('rate-period-overlap');
    const v = await view('guardianship');
    const next = await add(s['gap'], {
      beginOn: v.defaults.beginOn,
      endOn: v.defaults.endOn,
      monthlyCents: 56_000,
    });
    expect(next.status).toBe(201);
    s['p2'] = next.body.id;
    await submit(s['p2']);
    expect((await decide('return')).status).toBe(422);
    expect((await decide('return', 'SYN: the amount needs the new negotiation')).status).toBe(201);
    expect((await row(s['p2'])).status).toBe('denied');
  });

  it('ends an approved period early through review; a denied early end keeps the end in force', async () => {
    const before = await row(s['p1']);
    const earlier = addDays(s['start'], 120);
    const end = async () =>
      api()
        .post(`/api/v1/finance/subsidy-rates/${s['p1']}/transitions/end-early`)
        .set(await as('caseworker'))
        .set('If-Match', await version(s['p1']))
        .send({ endOn: earlier });
    expect((await end()).status).toBe(201);
    expect(await row(s['p1'])).toMatchObject({
      status: 'review',
      end_on: earlier,
      approved_end_on: before.end_on,
    });
    expect((await decide('return', 'SYN: keep the full year')).status).toBe(201);
    expect(await row(s['p1'])).toMatchObject({
      status: 'approved',
      end_on: before.end_on,
      approved_end_on: before.end_on,
    });
    expect((await end()).status).toBe(201);
    expect((await decide('approve')).status).toBe(201);
    expect(await row(s['p1'])).toMatchObject({
      status: 'approved',
      end_on: earlier,
      approved_end_on: earlier,
      approval_on: today(),
    });
  });

  it('needs state office approval and its date above the cap for adoption (ADP3-36…3-40, Q10)', async () => {
    s['adp'] = await agreement('adoption', addDays(today(), -10));
    const v = await view('adoption');
    expect(v.defaults.beginOn).toBe(addDays(today(), -10));
    expect(v.cap.aboveCap).toBe('state-office-approval');
    const body = {
      beginOn: v.defaults.beginOn,
      endOn: v.defaults.endOn,
      monthlyCents: Number(s['cap']) + 500,
      transactionOn: today(),
    };
    const refused = await add(s['adp'], body);
    expect(refused.body.details[0].code).toBe('rate-state-office-approval-required');
    const noDate = await add(s['adp'], { ...body, stateOfficeApproved: true });
    expect(noDate.body.details[0].code).toBe('state-office-date-required');
    const ok = await add(s['adp'], {
      ...body,
      stateOfficeApproved: true,
      stateOfficeApprovedOn: today(),
      specialNeeds: true,
      specialNeedsBasis: 'sibling-group',
      relationship: 'SYN relative',
    });
    expect(ok.status).toBe(201);
    await submit(ok.body.id);
    expect((await row(ok.body.id)).rate_override).toBe(true);
    expect((await inbox()).find((a) => a.kind === 'finance.subsidy-rate')?.title).toMatch(
      /^Adoption agreement rate review · /,
    );
    expect((await decide('approve')).status).toBe(201);
    expect((await row(ok.body.id)).approval_on).toBe(today());
  });

  it('lets only the family worker change rates', async () => {
    const v = await view('guardianship', 'supervisor');
    expect(v.canWork).toBe(false);
    const r = await api()
      .post(`/api/v1/finance/subsidy-agreements/${s['gap']}/rates`)
      .set(await as('supervisor'))
      .send({ beginOn: today(), endOn: today(), monthlyCents: 100 });
    expect(r.status).toBe(403);
  });
});
