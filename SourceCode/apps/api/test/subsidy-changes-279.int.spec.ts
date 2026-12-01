import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 279 (GAP1-43; the client documents' switch rule; workflow `finance.subsidy-change`, guard
 * `change-valid`): changes to an approved guardianship or adoption subsidy agreement. A switch of the
 * guardian is refused until both guardians have their own provider ID; once approved, the rate period
 * paying on the effective date ends on that date (approved end too, so the payment run stops paying
 * the old primary), the primary and secondary change places and the worker is told to add a new rate
 * period. An extension past 18 stops at the day before the 21st birthday and moves the end in force.
 * The agreement, the rate and the guardianship are written directly (their screens are increments
 * 268-275). Synthetic data and amounts only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const localDay = (iso: string, plusDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date(new Date(iso).getTime() + plusDays * DAY),
  );
const BIRTH = '2010-06-01';
const END_18 = '2028-06-01';
const LATEST = '2031-05-31';

describe.skipIf(!url)('Increment 279: agreement changes (switch and extension)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const q = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, text, params);
  const view = async (program = 'guardianship', who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/finance/cases/${s['case']}/subsidy-changes`)
        .query({ childPersonId: s['child'], program })
        .set(await as(who))
        .expect(200)
    ).body;
  const inbox = async () =>
    (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body as { id: string; version: number; kind: string; title: string; summary?: string; link?: string }[];
  const decideIt = async (decision: 'approve' | 'return', note?: string) => {
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-change')!;
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision, note });
  };
  const post = async (agreementId: string, what: string, body: Record<string, unknown>, who = 'caseworker') =>
    api()
      .post(`/api/v1/finance/subsidy-agreements/${agreementId}/${what}`)
      .set(await as(who))
      .send(body);
  const provider = async (externalId: string, name: string) =>
    (
      await q<{ id: string }>(
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'kin-home', 'licensed', 2, $1, $1) RETURNING id`,
        [t.agencyId, externalId, name],
      )
    )[0]!.id;
  const agreement = async (program: string, startOn: string, p1: string | null, p2: string | null) =>
    (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_agreement (id, agency_id, case_id, child_person_id, program, agreement_type,
           start_on, end_on, provider1_ref_id, provider2_ref_id, status, workflow_version, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved', 1, $10, $10) RETURNING id`,
        [
          t.agencyId,
          s['case'],
          s['child'],
          program,
          program === 'guardianship' ? 'title-iv-e-guardianship' : 'title-iv-e-adoption-assistance',
          startOn,
          END_18,
          p1,
          p2,
          t.users['supervisor']!.id,
        ],
      )
    )[0]!.id;
  const ratePeriod = async (agreementId: string, beginOn: string, payee: string | null = null) =>
    (
      await q<{ id: string }>(
        `INSERT INTO finance.subsidy_rate_period (id, agency_id, agreement_id, begin_on, end_on, approved_end_on,
           monthly_cents, approval_on, status, workflow_version, created_by, updated_by, provider_ref_id)
         VALUES (gen_random_uuid(), $1, $2, $3, ($3::date + 364), ($3::date + 364), 55000, $3, 'approved', 1, $4, $4, $5)
         RETURNING id`,
        [t.agencyId, agreementId, beginOn, t.users['caseworker']!.id, payee],
      )
    )[0]!.id;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Switchfield');
    Object.assign(s, { case: opened.caseId, child: opened.child });
    s['caseNumber'] = (
      await q<{ case_number: string }>(`SELECT case_number FROM casework.service_case WHERE id = $1`, [
        s['case'],
      ])
    )[0]!.case_number;
    await q(`UPDATE person.person SET birth_date = $1 WHERE id = $2`, [BIRTH, s['child']]);
    s['p1'] = await provider('SYN-PRV-2791', 'SYN Kin Home Alder');
    s['p2'] = await provider('SYN-PRV-2792', 'SYN Kin Home Birch');
    // The guardianship granted by the closing checklist (Q6), one guardian's provider only.
    const start = localDay(ago(200));
    s['start'] = start;
    // The approved agreement carries the guardian's provider as provider 1 (the payees fix).
    s['gap'] = await agreement('guardianship', start, s['p1'], null);
    s['guardianship'] = (
      await q<{ id: string }>(
        `INSERT INTO casework.guardianship (id, agency_id, case_id, child_person_id, status, workflow_version,
           application_status, disclosure_status, closing_completed_on, home_study_confirmed, finalised_on,
           guardian_provider_id, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, $2, $3, 'finalised', 1, 'approved', 'approved', $4, true, $4, $5, $6, $6)
         RETURNING id`,
        [t.agencyId, s['case'], s['child'], start, s['p1'], t.users['caseworker']!.id],
      )
    )[0]!.id;
    s['rate'] = await ratePeriod(s['gap'], start, s['p1']);
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('refuses a switch unless both guardians have their own provider ID', async () => {
    const v = await view();
    expect(v.canWork).toBe(true);
    expect(v.agreement).toMatchObject({
      id: s['gap'],
      endOn: END_18,
      latestExtensionEnd: LATEST,
      maxExtendedAge: 21,
      primary: { providerId: 'SYN-PRV-2791' },
      secondary: null,
      switchAllowed: false,
    });
    expect(v.redetermination).toContain('redetermined every year');
    const refused = await post(s['gap']!, 'switches', { effectiveOn: localDay(ago(0)), reason: 'death' });
    expect(refused.status).toBe(422);
    expect(refused.body.details[0]).toMatchObject({ code: 'switch-provider-ids', field: 'toProviderRefId' });
    expect(refused.body.details[0].message).toBe(
      'The guardian can be switched only when both the primary and the secondary guardian have their own provider ID.',
    );
  });

  it('sends a switch to the supervisor (inbox title, link, one change at a time)', async () => {
    // A secondary guardian chosen after the approval: the switch reads it from the guardianship.
    await q(`UPDATE casework.guardianship SET secondary_provider_id = $1 WHERE id = $2`, [
      s['p2'],
      s['guardianship'],
    ]);
    const today = localDay(ago(0));
    expect((await view()).agreement).toMatchObject({ switchAllowed: true, secondary: { id: s['p2'] } });
    expect((await post(s['gap']!, 'switches', { effectiveOn: today, reason: 'not-a-reason' })).status).toBe(
      422,
    );
    expect(
      (await post(s['gap']!, 'switches', { effectiveOn: today, reason: 'death' }, 'supervisor')).status,
    ).toBe(403);
    const sent = await post(s['gap']!, 'switches', {
      effectiveOn: today,
      reason: 'death',
      notes: 'SYN: primary guardian deceased',
      toProviderRefId: s['p2'],
    });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({
      kind: 'switch-payee',
      status: 'review',
      fromProviderRefId: s['p1'],
      toProviderRefId: s['p2'],
    });
    s['switch'] = sent.body.id;
    const again = await post(s['gap']!, 'extensions', { extendTo: '2030-05-31' });
    expect(again.status).toBe(422);
    expect(again.body.details[0].code).toBe('change-pending');
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-change')!;
    expect(item.title).toBe(`Guardianship switch review · ${s['caseNumber']}`);
    expect(item.link).toBe(`/app/casework/cases/${s['case']}/subsidy-changes/${s['switch']}`);
    const at = await api()
      .get(`/api/v1/finance/subsidy-changes/${s['switch']}`)
      .set(await as('supervisor'))
      .expect(200);
    expect(at.body).toMatchObject({ caseId: s['case'], childPersonId: s['child'], program: 'guardianship' });
    const sv = await view('guardianship', 'supervisor');
    expect(sv.changes[0].approval).toBeTruthy();
    expect(sv.rail.pending).toMatchObject({ id: s['switch'], kind: 'switch-payee', effectiveOn: today });
  });

  it('on approval ends the rate period on the effective date and switches the primary', async () => {
    expect((await decideIt('return')).status).toBe(422);
    expect((await decideIt('approve')).status).toBe(201);
    const today = localDay(ago(0));
    const [rate] = await q<Record<string, unknown>>(
      `SELECT status, end_on::text, approved_end_on::text, provider_ref_id FROM finance.subsidy_rate_period WHERE id = $1`,
      [s['rate']],
    );
    expect(rate).toEqual({
      status: 'approved',
      end_on: today,
      approved_end_on: today,
      provider_ref_id: s['p1'],
    });
    const [a] = await q<Record<string, unknown>>(
      `SELECT provider1_ref_id, provider2_ref_id FROM finance.subsidy_agreement WHERE id = $1`,
      [s['gap']],
    );
    expect(a).toEqual({ provider1_ref_id: s['p2'], provider2_ref_id: s['p1'] });
    const v = await view();
    expect(v.changes[0]).toMatchObject({ status: 'approved', ratePeriodId: s['rate'] });
    expect(v.agreement.primary).toMatchObject({ id: s['p2'] });
    expect(v.nextRate).toMatchObject({ beginOn: localDay(ago(0), 1), provider: { id: s['p2'] } });
    expect(v.rail).toMatchObject({ pending: null, lastSwitchOn: today });
    // The new primary's rate period clears the notice; its payee defaults to the new primary.
    await ratePeriod(s['gap']!, localDay(ago(0), 1), s['p2']);
    expect((await view()).nextRate).toBeNull();
  });

  it('extends past 18 to the day before the 21st birthday at the latest, with the supervisor', async () => {
    const late = await post(s['gap']!, 'extensions', { extendTo: '2031-06-01' });
    expect(late.status).toBe(422);
    expect(late.body.details[0]).toMatchObject({ code: 'extension-after-max-age', field: 'extendTo' });
    expect((await post(s['gap']!, 'extensions', { extendTo: END_18 })).status).toBe(422);
    const first = await post(s['gap']!, 'extensions', { extendTo: '2029-06-01', reason: 'SYN: in school' });
    expect(first.status).toBe(201);
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-change')!;
    expect(item.title).toBe(`Guardianship extension review · ${s['caseNumber']}`);
    expect((await decideIt('return', 'SYN: school enrolment not on file')).status).toBe(201);
    const sent = await post(s['gap']!, 'extensions', { extendTo: LATEST, reason: 'SYN: in school' });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ kind: 'extension', effectiveOn: '2028-06-02', extendTo: LATEST });
    expect((await decide(api, as, 'finance.subsidy-change')).status).toBe(201);
    const v = await view();
    expect(v.agreement).toMatchObject({ endOn: LATEST, originalEndOn: END_18, extendedTo: LATEST });
    expect(v.rail).toMatchObject({ extendedTo: LATEST, originalEndOn: END_18 });
    expect(v.changes.map((c: { status: string }) => c.status)).toEqual(['approved', 'denied', 'approved']);
    const audit = await q<{ action: string }>(
      `SELECT action FROM audit.audit_event
        WHERE action LIKE 'finance.subsidy-change-%' OR action = 'finance.subsidy-rate-ended-by-switch'
        ORDER BY occurred_at`,
    );
    expect(audit.map((x) => x.action)).toEqual([
      'finance.subsidy-change-submitted',
      'finance.subsidy-rate-ended-by-switch',
      'finance.subsidy-change-approved',
      'finance.subsidy-change-submitted',
      'finance.subsidy-change-denied',
      'finance.subsidy-change-submitted',
      'finance.subsidy-change-approved',
    ]);
  });

  it('switches an adoptive parent the same way, with its own inbox title', async () => {
    await q(`UPDATE finance.subsidy_agreement SET status = 'ended' WHERE id = $1`, [s['gap']]);
    const adp = await agreement('adoption', localDay(ago(100)), s['p1']!, s['p2']!);
    const sent = await post(adp, 'switches', { effectiveOn: localDay(ago(1)), reason: 'divorce-separation' });
    expect(sent.status).toBe(201);
    const item = (await inbox()).find((a) => a.kind === 'finance.subsidy-change')!;
    expect(item.title).toBe(`Adoption switch review · ${s['caseNumber']}`);
    expect((await decide(api, as, 'finance.subsidy-change')).status).toBe(201);
    const v = await view('adoption');
    expect(v.agreement.primary).toMatchObject({ id: s['p2'] });
    expect(v.nextRate).toMatchObject({ beginOn: localDay(ago(0)) });
  });
});
