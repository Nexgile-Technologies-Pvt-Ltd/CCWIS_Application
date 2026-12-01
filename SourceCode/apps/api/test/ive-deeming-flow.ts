import type request from 'supertest';
import { expect } from 'vitest';
import { iveEntryStampChecks } from './ive-entry-stamp-flow.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;
type View = (who?: string) => Promise<Record<string, unknown>>;

// Increment 170: the verification is required on an income row (CJAMS Add Income).
const wages = (amountCents: number) => ({
  source: 'employment',
  earned: true,
  frequency: 'monthly',
  amountCents,
  verification: 'pay-stub',
});
const child = { key: 'child', label: 'SYN child', role: 'child', inUnit: true, incomes: [] };
const mother = (amountCents: number) => ({
  key: 'mother',
  label: 'SYN mother',
  role: 'parent',
  inUnit: true,
  incomes: amountCents ? [wages(amountCents)] : [],
});
const stepparent = {
  key: 'step',
  label: 'SYN stepparent',
  role: 'stepparent',
  inUnit: false,
  incomes: [wages(150_000)],
  dependentsOutsideUnit: 1,
  paidOutCents: 10_000,
};

/**
 * Increment 160, on a determined IV-E determination: the specialist records the removal home's
 * household; a stepparent's deemed income makes the child ineligible; with the mother's earnings
 * within the need standard it is eligible again. The IV-E supervisor reads the trace. Leaves the
 * determination determined and eligible.
 */
export async function iveDeemingChecks({ api, as, id, view }: { api: Api; as: As; id: string; view: View }) {
  const path = `/api/v1/eligibility/determinations/${id}/household`;
  const put = async (who: string, body: Record<string, unknown>, status: number, ifMatch = true) => {
    const v = await view();
    const req = api()
      .put(path)
      .set(await as(who));
    if (ifMatch) req.set('If-Match', String(v['version']));
    return req.send(body).expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  };
  const determine = async () => {
    await api()
      .post(`/api/v1/eligibility/determinations/${id}/determine`)
      .set(await as('ivespec'))
      .expect(201);
    const v = await view();
    const afdc = (v['components'] as { key: string; result: string; reason: string }[]).find(
      (c) => c.key === 'income-summary',
    )!;
    return { v, afdc };
  };
  const withStep = { month: '2026-08', members: [mother(0), child, stepparent] };

  await put('ivespec', withStep, 422, false);
  await put('otherSpec', withStep, 403);
  await put('ivespec', { ...withStep, members: [{ ...child, role: 'cousin' }] }, 422);
  await put('ivespec', { ...withStep, members: [child, { ...child }] }, 422);

  const preview = await api()
    .post(`${path}/preview`)
    .set(await as('ivespec'))
    .send(withStep)
    .expect(201);
  expect(preview.body).toMatchObject({ unitSize: 2, deemedIncomeCents: 87_300, incomeTestMet: false });
  expect((await view())['household']).toBeNull();

  const saved = await put('ivespec', withStep, 200);
  expect(saved.body.deemedIncome.deemedIncomeCents).toBe(87_300);
  expect((await view())['outcome']).toBeNull();
  let r = await determine();
  expect(r.v['outcome']).toBe('ineligible');
  expect(r.afdc).toMatchObject({ result: 'fail' });
  expect(r.afdc.reason).toMatch(
    /Gross income for the household \$873\.00 is greater than the gross income limit \$808\.45/,
  );

  await put('ivespec', { month: '2026-08', members: [mother(50_000), child] }, 200);
  r = await determine();
  expect(r.v['outcome']).toBe('eligible-reimbursable');
  expect(r.afdc.reason).toMatch(/Countable income \$410\.00 .* within the need standard \$437\.00 for 2/);
  expect(r.v['ruleRefs']).toEqual(
    expect.arrayContaining([
      'ive.afdc-income-rules@v1',
      'ive.afdc-member-treatment@v1',
      'ive.income-frequency@v1',
    ]),
  );
  // Increment 170 (S3 TitleIV-E_Foster_care r126–r132): the unit's assets over the allowance fail
  // ASSETS; the household is filled from the case (members and Finance › Income).
  const rich = {
    ...mother(50_000),
    assets: [{ type: 'cash', verification: 'cares-verified', marketValueCents: 1_000_100 }],
  };
  await put('ivespec', { month: '2026-08', members: [rich, child] }, 200);
  r = await determine();
  expect(r.v['outcome']).toBe('ineligible');
  const assets = (r.v['components'] as { key: string; result: string; reason: string }[]).find(
    (c) => c.key === 'assets',
  )!;
  expect(assets).toMatchObject({ result: 'fail' });
  expect(assets.reason).toMatch(/\$10,001\.00 is more than the asset allowance \$10,000\.00/);
  await put(
    'ivespec',
    { month: '2026-08', members: [{ ...rich, assets: [{ ...rich.assets[0]!, type: 'not-a-type' }] }, child] },
    422,
  );
  const prefill = await api()
    .get(`${path}/prefill`)
    .set(await as('ivespec'))
    .expect(200);
  expect(prefill.body.members[0]).toMatchObject({ role: 'child', inUnit: true });
  expect(prefill.body.members.length).toBeGreaterThan(1);
  await iveEntryStampChecks({ api, as, id, view }); // Increment 183
  await put('ivespec', { month: '2026-08', members: [mother(50_000), child] }, 200);
  r = await determine();
  expect(r.v['outcome']).toBe('eligible-reimbursable');
  const sup = await view('ivesup');
  const deemed = sup['deemedIncome'] as { countableIncomeCents: number; trace: { step: string }[] };
  expect(deemed.countableIncomeCents).toBe(41_000);
  expect(deemed.trace.map((l) => l.step)).toEqual(expect.arrayContaining(['monthly', 'work', 'countable']));
}
