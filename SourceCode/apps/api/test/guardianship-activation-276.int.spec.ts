import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { ago, approvedPlacement, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 276 (GAP2-4, GAP3-7, GAP3-18…3-20, GAP4-23): the first approved guardianship subsidy
 * rate period makes the guardianship active from the agreement start; the child's out-of-home
 * program assignment ends on that date and a guardianship assistance assignment opens on it,
 * updated by the approving supervisor; the case's program label lists both programs. The
 * guardianship (granted by the closing checklist, Q6) and the agreement are written directly (their
 * screens are covered by increments 270 and 274). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!url)('guardianship activation (increment 276)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s = {} as Record<'case' | 'child' | 'provider' | 'guardianship' | 'start' | 'gap' | 'p1', string>;
  const q = <R extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, sql, params);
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
      .set('If-Match', await version(id))
      .expect(201);
  const decide = async (decision: 'approve' | 'return', note?: string) => {
    const items = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as { id: string; version: number; kind: string }[];
    const item = items.find((a) => a.kind === 'finance.subsidy-rate')!;
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision, note })
      .expect(201);
  };
  const activeOn = async () =>
    (
      await q<{ active_on: string | null }>(
        `SELECT to_char(active_on, 'YYYY-MM-DD') active_on FROM casework.guardianship WHERE id = $1`,
        [s['guardianship']],
      )
    )[0]!.active_on;
  const assignments = async () =>
    q<{
      program_area: string;
      start_on: string;
      end_on: string | null;
      end_reason: string | null;
      updated_by: string;
    }>(
      `SELECT program_area, to_char(start_on, 'YYYY-MM-DD') start_on, to_char(end_on, 'YYYY-MM-DD') end_on,
              end_reason, updated_by
         FROM person.program_assignment
        WHERE record_id = $1 AND person_id = $2 AND deleted_at IS NULL ORDER BY start_on, program_area`,
      [s['case'], s['child']],
    );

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
    // Granted by the closing checklist (increment 270, Q6).
    s['guardianship'] = (
      await q<{ id: string }>(
        `INSERT INTO casework.guardianship (id, agency_id, case_id, child_person_id, status, workflow_version,
           application_status, disclosure_status, closing_completed_on, home_study_confirmed, finalised_on,
           created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'finalised', 1, 'approved', 'approved', $4, true, $4, $5, $5)
         RETURNING id`,
        [t.agencyId, s['case'], s['child'], today(), t.users['caseworker']!.id],
      )
    )[0]!.id;
    // The guardianship start (the custody and guardianship order date), after the removal date.
    s['start'] = addDays(today(), -5);
    s['gap'] = (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
           start_on, end_on, provider1_ref_id, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'guardianship', 'title-iv-e-guardianship', $4, $5, $6,
           'approved', 1, $7, $7) RETURNING id`,
        [
          t.agencyId,
          s['case'],
          s['child'],
          s['start'],
          addDays(s['start'], 365 * 8),
          s['provider'],
          t.users['supervisor']!.id,
        ],
      )
    )[0]!.id;
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('is not active before a rate is approved; a denied rate does not activate it', async () => {
    expect(await activeOn()).toBeNull();
    const before = await assignments();
    expect(before.map((a) => [a.program_area, a.end_on])).toEqual([['out-of-home', null]]);
    const saved = await api()
      .post(`/api/v1/finance/subsidy-agreements/${s['gap']}/rates`)
      .set(await as('caseworker'))
      .send({ beginOn: s['start'], endOn: addDays(s['start'], 364), monthlyCents: 50_000 })
      .expect(201);
    s['p1'] = saved.body.id;
    await submit(s['p1']);
    await decide('return', 'SYN: check the negotiated amount');
    expect(await activeOn()).toBeNull();
    const steps = await api()
      .get(`/api/v1/casework/guardianships/${s['guardianship']}/steps`)
      .set(await as('caseworker'))
      .expect(200);
    expect(steps.body.activeOn).toBeNull();
  });

  it('the first approved rate activates the guardianship and changes the program assignments (GAP3-20)', async () => {
    await submit(s['p1']);
    await decide('approve');
    expect(await activeOn()).toBe(s['start']);
    const rows = await assignments();
    const ooh = rows.find((a) => a.program_area === 'out-of-home')!;
    const gap = rows.find((a) => a.program_area === 'guardianship-assistance')!;
    expect(ooh).toMatchObject({ end_on: s['start'], end_reason: 'moved-program' });
    expect(gap).toMatchObject({ start_on: s['start'], end_on: null, updated_by: t.users['supervisor']!.id });
    const audit = await q<{ action: string }>(
      `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action = 'casework.guardianship-activated'`,
      [s['case']],
    );
    expect(audit).toHaveLength(1);
    const steps = await api()
      .get(`/api/v1/casework/guardianships/${s['guardianship']}/steps`)
      .set(await as('caseworker'))
      .expect(200);
    expect(steps.body.activeOn).toBe(s['start']);
  });

  it('the case lists and the case header show both programs (GAP3-18, GAP3-19, GAP4-23)', async () => {
    const listed = async () =>
      (
        (
          await api()
            .get('/api/v1/casework/cases')
            .set(await as('caseworker'))
            .expect(200)
        ).body as { id: string; programAreas: string[]; programCode: string }[]
      ).find((c) => c.id === s['case'])!;
    // The case's own program (here child protection, from the investigation) stays in the label.
    expect(await listed()).toMatchObject({
      programAreas: ['guardianship-assistance', 'child-protection'],
      programCode: 'GA/CPS',
    });
    // The video's case, whose program the supervisor set to Out of Home.
    await q(`UPDATE casework.service_case SET program_area = 'out-of-home' WHERE id = $1`, [s['case']]);
    const mine = await listed();
    expect(mine).toMatchObject({
      programAreas: ['guardianship-assistance', 'out-of-home'],
      programCode: 'GA/OOH',
    });
    const view = await api()
      .get(`/api/v1/casework/cases/${s['case']}`)
      .set(await as('caseworker'))
      .expect(200);
    expect(view.body.programAreas).toEqual(mine.programAreas);
    expect(view.body.programCode).toBe(mine.programCode);
  });

  it('a later approved rate changes nothing, and the program cannot be added by hand', async () => {
    const second = await api()
      .post(`/api/v1/finance/subsidy-agreements/${s['gap']}/rates`)
      .set(await as('caseworker'))
      .send({ beginOn: addDays(s['start'], 365), endOn: addDays(s['start'], 400), monthlyCents: 50_000 })
      .expect(201);
    await submit(second.body.id);
    await decide('approve');
    expect((await assignments()).filter((a) => a.program_area === 'guardianship-assistance')).toHaveLength(1);
    const manual = await api()
      .post('/api/v1/person/program-assignments')
      .set(await as('caseworker'))
      .send({
        recordType: 'casework.service-case',
        recordId: s['case'],
        personId: s['child'],
        programArea: 'guardianship-assistance',
        startOn: today(),
      });
    expect(manual.status).toBe(422);
    expect(manual.body.details[0].code).toBe('SYSTEM_ONLY');
  });
});
