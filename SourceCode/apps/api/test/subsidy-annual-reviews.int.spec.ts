import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { ago, approvedPlacement, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 277 (ADR-014; GAP3-22, GAP4-37…4-41, ADP4-38; Q7): the annual reviews of a guardianship
 * and an adoption agreement. The agreements, the approved rate period and the guardianship record
 * are written directly (their screens are covered by 268-275). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const addYears = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;
const KEYS = [
  'legallyResponsible',
  'financialSupport',
  'residesWith',
  'attendingSchool',
  'documentsProvided',
  'turns18Within12Months',
  'disabilityContinuation',
  'educationProgram',
  'barriersProgram',
  'formComplete',
];
const allYes = Object.fromEntries(KEYS.map((k) => [k, 'yes']));

describe.skipIf(!url)('subsidy annual reviews (increment 277)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  type Key =
    'case' | 'child' | 'provider' | 'guardianship' | 'start' | 'gap' | 'rateEnd' | 'r1' | 'adp' | 'a1';
  const s = {} as Record<Key, string>;
  const q = <R extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, sql, params);
  const view = async (program: string, who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/subsidy-reviews`)
        .query({ childPersonId: s['child'], program })
        .set(await as(who))
        .expect(200)
    ).body;
  const add = async (agreementId: string, body: Record<string, unknown>, who = 'caseworker') =>
    api()
      .post(`/api/v1/finance/subsidy-agreements/${agreementId}/reviews`)
      .set(await as(who))
      .send(body);
  const version = async (id: string) =>
    String(
      (
        await q<{ version: number }>(`SELECT version FROM finance.subsidy_annual_review WHERE id = $1`, [id])
      )[0]!.version,
    );
  const put = async (id: string, body: Record<string, unknown>) =>
    api()
      .put(`/api/v1/finance/subsidy-reviews/${id}`)
      .set(await as('caseworker'))
      .set('If-Match', await version(id))
      .send(body);
  const submit = async (id: string) =>
    api()
      .post(`/api/v1/finance/subsidy-reviews/${id}/transitions/submit`)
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
      subjectId: string;
      link?: string;
      group?: string;
      event?: string;
    }[];
  const decide = async (id: string, decision: 'approve' | 'return', note?: string) => {
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-review' && a.subjectId === id)!;
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision, note });
  };
  const status = async (id: string) =>
    (await q<{ status: string }>(`SELECT status FROM finance.subsidy_annual_review WHERE id = $1`, [id]))[0]!
      .status;
  const timers = async (agreementId: string) =>
    q<{ status: string; due: string; label: string }>(
      `SELECT status, to_char(due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') due, label FROM workflow.timer
        WHERE key = $1 ORDER BY created_at`,
      [`subsidy-review:${agreementId}`],
    );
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
    // The guardianship granted by the saved closing checklist (increment 270, Q6).
    s['guardianship'] = (
      await q<{ id: string }>(
        `INSERT INTO casework.guardianship (id, agency_id, case_id, child_person_id, status, workflow_version,
           application_status, disclosure_status, closing_completed_on, home_study_confirmed, finalised_on,
           created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'finalised', 1, 'approved', 'approved', $5, true, $5, $4, $4)
         RETURNING id`,
        [t.agencyId, s['case'], s['child'], t.users['caseworker']!.id, today()],
      )
    )[0]!.id;
    s['start'] = addDays(today(), -300);
    s['gap'] = await agreement('guardianship', s['start']);
    s['rateEnd'] = addDays(s['start'], 364);
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('waits for an approved subsidy rate, then defaults the review date to the rate end (GAP3-22, GAP4-37)', async () => {
    const locked = await add(s['gap'], { reviewOn: today(), answers: {} });
    expect(locked.status).toBe(422);
    expect(locked.body.message).toMatch(/subsidy rate/i);
    await q(
      `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, provider_ref_id, begin_on, end_on,
         approved_end_on, monthly_cents, approval_on, status, workflow_version, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $5, 55000, $4, 'approved', 1, $6, $6)`,
      [t.agencyId, s['gap'], s['provider'], s['start'], s['rateEnd'], t.users['caseworker']!.id],
    );
    const v = await view('guardianship');
    expect(v.canWork).toBe(true);
    expect(v.form.key).toBe('finance.gap-annual-review');
    expect(v.form.questions).toHaveLength(10);
    expect(v.form.questions[0]).toMatchObject({
      label: 'Guardian is legally responsible for child?',
      options: [{ key: 'yes' }, { key: 'no' }],
    });
    expect(v.defaults.reviewOn).toBe(s['rateEnd']);
    expect(v.addBlockedReason).toBeNull();
    expect(v.rail).toMatchObject({ nextDueOn: addYears(s['start'], 1), last: null, pending: null });
  });

  it('saves Incomplete, refuses a second open review and sends only a complete review (answers-complete)', async () => {
    const saved = await add(s['gap'], {
      reviewOn: s['rateEnd'],
      answers: { legallyResponsible: 'yes' },
      signer1SignedOn: today(),
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body).toMatchObject({ status: 'incomplete', formKey: 'finance.gap-annual-review' });
    s['r1'] = saved.body.id;
    const second = await add(s['gap'], { reviewOn: s['rateEnd'] });
    expect(second.status).toBe(422);
    expect((await view('guardianship')).addBlockedReason).toMatch(/finish it first/);
    const future = await put(s['r1'], { reviewOn: s['rateEnd'], directorSignedOn: addDays(today(), 2) });
    expect(future.status).toBe(422);
    const bad = await put(s['r1'], { reviewOn: s['rateEnd'], answers: { legallyResponsible: 'maybe' } });
    expect(bad.status).toBe(422);
    const early = await submit(s['r1']);
    expect(early.status).toBe(422);
    const fields = early.body.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        'answers.financialSupport',
        'answers.formComplete',
        'completed',
        'directorSignedOn',
      ]),
    );
    expect((await view('guardianship')).reviews[0].missing.length).toBeGreaterThan(0);
  });

  it('submits for supervisor approval with the inbox row and its link (GAP4-38, GAP4-39)', async () => {
    const full = await put(s['r1'], {
      reviewOn: s['rateEnd'],
      answers: allYes,
      completed: true,
      signer1SignedOn: today(),
      directorSignedOn: today(),
      signatures: { signer1: { method: 'typed', typedName: 'SYN Guardian One' } },
    });
    expect(full.status, JSON.stringify(full.body)).toBe(200);
    const sent = await submit(s['r1']);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(await status(s['r1'])).toBe('review');
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-review');
    expect(item).toMatchObject({
      group: 'guardianship-adoption',
      event: 'Guardianship annual review',
      link: `/app/casework/cases/${s['case']}/guardianship/${s['guardianship']}/annual-review`,
    });
    expect(item!.title).toMatch(/^Guardianship annual review · /);
    const located = await api()
      .get(`/api/v1/finance/subsidy-reviews/${s['r1']}`)
      .set(await as('supervisor'))
      .expect(200);
    expect(located.body).toMatchObject({ caseId: s['case'], program: 'guardianship' });
    const locked = await put(s['r1'], { reviewOn: s['rateEnd'] });
    expect(locked.status).toBe(422);
    expect(locked.body.message).toBe('This annual review is with the supervisor.');
    const sup = await view('guardianship', 'supervisor');
    expect(sup.reviews[0].approval).toMatchObject({ id: expect.any(String) });
    expect(sup.rail.pending).toMatchObject({ id: s['r1'], status: 'review' });
    expect((await view('guardianship')).reviews[0].approval).toBeNull();
  });

  it('denies only with a reason; a denied review is corrected and approved, then view only (GAP4-40, GAP4-41)', async () => {
    expect((await decide(s['r1'], 'return')).status).toBe(422);
    expect(
      (await decide(s['r1'], 'return', 'SYN: the director date is missing on the paper form')).status,
    ).toBe(201);
    expect(await status(s['r1'])).toBe('denied');
    expect((await view('guardianship')).rail.last).toMatchObject({ status: 'denied' });
    expect(
      (
        await put(s['r1'], {
          reviewOn: s['rateEnd'],
          answers: allYes,
          completed: true,
          signer1SignedOn: today(),
          directorSignedOn: today(),
        })
      ).status,
    ).toBe(200);
    expect((await submit(s['r1'])).status).toBe(201);
    const approved = await decide(s['r1'], 'approve');
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    expect(await status(s['r1'])).toBe('approved');
    const viewOnly = await put(s['r1'], { reviewOn: s['rateEnd'] });
    expect(viewOnly.status).toBe(422);
    expect(viewOnly.body.message).toBe('An approved annual review is view only.');
    const v = await view('guardianship');
    expect(v.rail).toMatchObject({
      nextDueOn: addYears(s['start'], 2),
      last: { status: 'approved', reviewOn: s['rateEnd'] },
      pending: null,
    });
    expect(v.addBlockedReason).toBeNull();
    // The work-list reminder for the next anniversary (annual-review-months).
    const open = (await timers(s['gap'])).filter((x) => x.status === 'open');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ due: addYears(s['start'], 2) });
    expect(open[0]!.label).toMatch(/^Guardianship annual review due · /);
    const steps = await api()
      .get(`/api/v1/casework/guardianships/${s['guardianship']}/steps`)
      .set(await as('caseworker'))
      .expect(200);
    expect(steps.body.steps.find((x: { key: string }) => x.key === 'annual-review')).toMatchObject({
      status: 'approved',
      available: true,
    });
  });

  it('lets only the family worker add a review', async () => {
    const other = await add(s['gap'], { reviewOn: today() }, 'supervisor');
    expect(other.status).toBe(403);
  });

  it('uses the separate adoption form, with its own inbox title and link (Q7, ADP4-38)', async () => {
    s['adp'] = await agreement('adoption', addDays(today(), -20));
    const v = await view('adoption');
    expect(v.form.key).toBe('finance.adoption-annual-review');
    expect(v.form.questions[0].label).toBe('Adoptive parent is legally responsible for child?');
    expect(v.defaults.reviewOn).toBe(addYears(addDays(today(), -20), 1));
    const saved = await add(s['adp'], {
      reviewOn: today(),
      answers: allYes,
      completed: true,
      signer1SignedOn: today(),
      directorSignedOn: today(),
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.formKey).toBe('finance.adoption-annual-review');
    s['a1'] = saved.body.id;
    expect((await submit(s['a1'])).status).toBe(201);
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-review' && a.subjectId === s['a1']);
    expect(item!.title).toMatch(/^Adoption annual review · /);
    expect(item).toMatchObject({
      event: 'Adoption annual review',
      link: `/app/casework/cases/${s['case']}/annual-reviews/${s['a1']}`,
    });
    expect((await decide(s['a1'], 'approve')).status).toBe(201);
    const open = (await timers(s['adp'])).filter((x) => x.status === 'open');
    expect(open[0]!.label).toMatch(/^Adoption annual review due · /);
  });
});
