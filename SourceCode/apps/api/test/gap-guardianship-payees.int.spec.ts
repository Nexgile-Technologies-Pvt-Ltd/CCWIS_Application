import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completeAgreement } from './gap-agreement-274.js';
import { dateAgo, gapTenant } from './gap-setup-274.js';
import { tenantQuery } from './support.js';

/**
 * Payees fix (flagged by increment 279; increments 273, 274, 275): the guardianship agreement takes
 * its providers from the guardians (provider 1 = primary guardian's provider, provider 2 = the
 * secondary guardian's own provider) when it is drafted, sent and approved; a new rate period's
 * payee defaults to provider 1; the subsidy payment run pays the primary guardian for a whole month.
 * After an approved switch (279) the new primary is provider 1, the next rate period pays them, and
 * the month of the switch pays each guardian their days. Everything runs through the API except the
 * agreement's start (the order of custody and guardianship) and the closing checklist (Q6), which
 * are written directly. Synthetic data and amounts only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The first day of the month `back` months before today's month (agency time). */
const monthStart = (back: number) => {
  const today = dateAgo(0);
  const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, 1));
  return d.toISOString().slice(0, 10);
};

describe.skipIf(!url)('guardianship payees (payees fix)', () => {
  let g: Awaited<ReturnType<typeof gapTenant>>;
  const s: Record<string, string> = {};
  let monthly = 0;
  const q = <R extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    tenantQuery<R>(g.t.pool, g.t.agencyId, sql, params);
  const agreementRow = async () =>
    (
      await q<{ provider1_ref_id: string | null; provider2_ref_id: string | null; status: string }>(
        `SELECT provider1_ref_id, provider2_ref_id, status FROM finance.subsidy_agreement WHERE id = $1`,
        [s['agreement']],
      )
    )[0]!;
  const view = async () =>
    (
      await g
        .api()
        .get(`/api/v1/finance/cases/${g.s['case']}/subsidy-agreements?program=guardianship`)
        .set(await g.cw())
        .expect(200)
    ).body.agreements[0];
  const rates = async () =>
    (
      await g
        .api()
        .get(`/api/v1/finance/cases/${g.s['case']}/subsidy-rates`)
        .query({ childPersonId: g.s['child'], program: 'guardianship' })
        .set(await g.cw())
        .expect(200)
    ).body;
  /** The worker adds a rate period (no payee chosen), sends it and the supervisor approves it. */
  const approvedRate = async (beginOn: string, endOn: string) => {
    const added = await g
      .api()
      .post(`/api/v1/finance/subsidy-agreements/${s['agreement']}/rates`)
      .set(await g.cw())
      .send({ beginOn, endOn, monthlyCents: monthly });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const id = added.body.id as string;
    const [rp] = await q<{ version: number }>(
      `SELECT version FROM finance.subsidy_rate_period WHERE id = $1`,
      [id],
    );
    const sent = await g
      .api()
      .post(`/api/v1/finance/subsidy-rates/${id}/transitions/submit`)
      .set(await g.cw())
      .set('If-Match', String(rp!.version));
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    await g.approve('finance.subsidy-rate', 'supervisor');
    return id;
  };
  const runFor = async (month: string) => {
    const created = await g
      .api()
      .post('/api/v1/finance/runs')
      .set(await g.as('finWorker'))
      .send({ month, type: 'subsidy' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const lines = await q<{
      provider_ref_id: string;
      amount_cents: number;
      days: number;
      rate_period_id: string;
    }>(
      `SELECT provider_ref_id, amount_cents, days, rate_period_id FROM finance.subsidy_payment
        WHERE run_id = $1 ORDER BY service_from`,
      [created.body.id],
    );
    return { run: created.body, lines };
  };

  beforeAll(async () => {
    g = await gapTenant();
    s['primary'] = (
      await q<{ id: string }>(`SELECT id FROM provider.provider_ref WHERE external_id = 'SYN-PRV-274'`)
    )[0]!.id;
    s['secondary'] = (
      await q<{ id: string }>(
        `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
         VALUES (gen_random_uuid(), $1, 'SYN-PRV-274B', 'SYN Kin Home Birch', 'kin-home', 'licensed', 2, $2, $2)
         RETURNING id`,
        [g.t.agencyId, g.t.users['supervisor']!.id],
      )
    )[0]!.id;
    await q(`UPDATE person.person SET birth_date = '2015-03-01' WHERE id = $1`, [g.s['child']]);
    // 269: the secondary guardian has their own provider (Search provider on the application).
    const [gs] = await q<{ version: number }>(`SELECT version FROM casework.guardianship WHERE id = $1`, [
      g.s['guardianship'],
    ]);
    const chosen = await g
      .api()
      .put(`/api/v1/casework/guardianships/${g.s['guardianship']}/application/guardians`)
      .set(await g.cw())
      .set('If-Match', String(gs!.version))
      .send({ primaryProviderId: s['primary'], secondaryProviderId: s['secondary'] });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(200);
    await g
      .api()
      .post(`/api/v1/casework/guardianships/${g.s['guardianship']}/application/submit`)
      .set(await g.cw())
      .expect(201);
    await g.approve('casework.gap-application');
  }, 600_000);

  afterAll(async () => {
    await g?.t.close();
  });

  it('takes provider 1 and 2 from the guardians when drafted, sent and approved', async () => {
    const created = await g
      .api()
      .post(`/api/v1/finance/cases/${g.s['case']}/subsidy-agreements`)
      .set(await g.cw())
      .send({ childPersonId: g.s['child'], ...completeAgreement(dateAgo(3), dateAgo(3)) });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    s['agreement'] = created.body.id;
    expect(await agreementRow()).toMatchObject({
      provider1_ref_id: s['primary'],
      provider2_ref_id: s['secondary'],
    });
    // The step shows who will be paid before it is sent.
    expect((await view()).payees).toEqual([
      { position: 1, id: s['primary'], providerId: 'SYN-PRV-274', name: 'SYN Kin Home Aspen' },
      { position: 2, id: s['secondary'], providerId: 'SYN-PRV-274B', name: 'SYN Kin Home Birch' },
    ]);
    // Approval sets them again from the guardians (cleared here while in review to show it).
    await g
      .api()
      .post(`/api/v1/finance/subsidy-agreements/${s['agreement']}/transitions/submit`)
      .set(await g.cw())
      .expect(201);
    await q(
      `UPDATE finance.subsidy_agreement SET provider1_ref_id = NULL, provider2_ref_id = NULL WHERE id = $1`,
      [s['agreement']],
    );
    await g.approve('finance.subsidy-agreement', 'supervisor');
    expect(await agreementRow()).toEqual({
      provider1_ref_id: s['primary'],
      provider2_ref_id: s['secondary'],
      status: 'approved',
    });
    const audit = await q<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit.audit_event WHERE action = 'finance.subsidy-agreement-approved'`,
    );
    expect(audit[0]!.after).toMatchObject({ provider1RefId: s['primary'], provider2RefId: s['secondary'] });
  });

  it('defaults the rate period payee to provider 1 and pays the primary guardian a whole month', async () => {
    // The order of custody and guardianship (D3) and the saved closing checklist (Q6), written directly.
    s['start'] = monthStart(4);
    await q(`UPDATE finance.subsidy_agreement SET start_on = $1 WHERE id = $2`, [s['start'], s['agreement']]);
    await q(
      `UPDATE casework.guardianship
          SET closing_completed_on = $1, home_study_confirmed = true, status = 'finalised', finalised_on = $1,
              disclosure_status = 'approved'
        WHERE id = $2`,
      [dateAgo(1), g.s['guardianship']],
    );
    const v = await rates();
    expect(v.agreement.providers.map((p: { id: string }) => p.id)).toEqual([s['primary'], s['secondary']]);
    monthly = Math.min(50_000, v.cap.capCents);
    s['rate1'] = await approvedRate(s['start'], addDays(s['start'], 364));
    const [rate] = await q<{ provider_ref_id: string; status: string }>(
      `SELECT provider_ref_id, status FROM finance.subsidy_rate_period WHERE id = $1`,
      [s['rate1']],
    );
    expect(rate).toEqual({ provider_ref_id: s['primary'], status: 'approved' });
    const month = monthStart(3).slice(0, 7);
    const { run, lines } = await runFor(month);
    expect(run).toMatchObject({ paymentCount: 1, totalCents: monthly });
    expect(lines).toEqual([
      expect.objectContaining({
        provider_ref_id: s['primary'],
        amount_cents: monthly,
        rate_period_id: s['rate1'],
      }),
    ]);
  });

  it('after an approved switch the new primary is provider 1 and the month is split between the guardians', async () => {
    const effectiveOn = addDays(monthStart(2), 14);
    const sent = await g
      .api()
      .post(`/api/v1/finance/subsidy-agreements/${s['agreement']}/switches`)
      .set(await g.cw())
      .send({
        effectiveOn,
        reason: 'death',
        notes: 'SYN: primary guardian deceased',
        toProviderRefId: s['secondary'],
      });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(sent.body).toMatchObject({ fromProviderRefId: s['primary'], toProviderRefId: s['secondary'] });
    await g.approve('finance.subsidy-change', 'supervisor');
    expect(await agreementRow()).toMatchObject({
      provider1_ref_id: s['secondary'],
      provider2_ref_id: s['primary'],
    });
    const [ended] = await q<{ end_on: string; approved_end_on: string; provider_ref_id: string }>(
      `SELECT end_on::text, approved_end_on::text, provider_ref_id FROM finance.subsidy_rate_period WHERE id = $1`,
      [s['rate1']],
    );
    expect(ended).toEqual({
      end_on: effectiveOn,
      approved_end_on: effectiveOn,
      provider_ref_id: s['primary'],
    });
    // The new primary's rate period: its payee defaults to the new provider 1.
    s['rate2'] = await approvedRate(addDays(effectiveOn, 1), addDays(effectiveOn, 300));
    const [next] = await q<{ provider_ref_id: string }>(
      `SELECT provider_ref_id FROM finance.subsidy_rate_period WHERE id = $1`,
      [s['rate2']],
    );
    expect(next!.provider_ref_id).toBe(s['secondary']);
    // The switch month: the old primary up to the effective date, the new primary from the day after;
    // one amount for the whole month (Q9), shared between the two lines.
    const { lines } = await runFor(monthStart(2).slice(0, 7));
    expect(lines.map((l) => [l.provider_ref_id, l.rate_period_id, l.days])).toEqual([
      [s['primary'], s['rate1'], 15],
      [s['secondary'], s['rate2'], expect.any(Number)],
    ]);
    expect(lines.reduce((n, l) => n + l.amount_cents, 0)).toBe(monthly);
  });
});
